/** In-memory stand-in with the same contract and semantics as repo.pg.js. */
import { randomUUID } from 'node:crypto';
import { noDriver, notFound } from './errors.js';

const toRad = (d) => (d * Math.PI) / 180;
function haversineM(a, b) {
  const R = 6_371_000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function makeMemoryRepo() {
  const drivers = new Map();
  const assignments = new Map(); // orderId -> row

  async function seedDrivers(list) {
    drivers.clear(); assignments.clear();
    for (const d of list) {
      const id = d.driver_id || randomUUID();
      drivers.set(id, { driver_id: id, name: d.name, status: d.status || 'AVAILABLE', lat: d.lat, lng: d.lng });
    }
  }

  async function listDrivers() { return [...drivers.values()]; }

  async function assignDriver({ orderId, pickup, radiusM = Number(process.env.DISPATCH_RADIUS_M || 30000) }) {
    const existing = assignments.get(orderId);
    if (existing) return { ...existing, replayed: true };
    const candidates = [...drivers.values()]
      .filter((d) => d.status === 'AVAILABLE' && haversineM(pickup, d) <= radiusM)
      .sort((a, b) => haversineM(pickup, a) - haversineM(pickup, b));
    if (!candidates[0]) throw noDriver();
    const driver = candidates[0];
    driver.status = 'BUSY';
    const row = { assignment_id: randomUUID(), order_id: orderId, driver_id: driver.driver_id, status: 'ASSIGNED', name: driver.name };
    assignments.set(orderId, row);
    return { ...row, driver: { driver_id: driver.driver_id, name: driver.name, lat: driver.lat, lng: driver.lng }, replayed: false };
  }

  async function releaseDriver({ orderId }) {
    const a = assignments.get(orderId);
    if (!a || a.status !== 'ASSIGNED') return { released: 0 };
    a.status = 'RELEASED';
    const d = drivers.get(a.driver_id);
    if (d) d.status = 'AVAILABLE';
    return { released: 1 };
  }

  async function updateLocation({ driverId, lat, lng }) {
    const d = drivers.get(driverId);
    if (d) { d.lat = lat; d.lng = lng; }
  }

  async function getAssignment(orderId) {
    const a = assignments.get(orderId);
    if (!a) throw notFound(`no assignment for order ${orderId}`);
    return { ...a, driver_name: drivers.get(a.driver_id)?.name };
  }

  async function addDriver({ name, lat, lng }) {
    const d = { driver_id: randomUUID(), name, status: 'AVAILABLE', lat, lng };
    drivers.set(d.driver_id, d);
    return { driver_id: d.driver_id, name: d.name, status: d.status };
  }

  async function setDriverStatus({ driverId, status }) {
    const d = drivers.get(driverId);
    if (!d || d.status === 'BUSY') throw notFound(`no settable driver ${driverId} (missing or BUSY)`);
    d.status = status;
    return { driver_id: d.driver_id, name: d.name, status: d.status };
  }

  return { seedDrivers, listDrivers, assignDriver, releaseDriver, updateLocation, getAssignment, addDriver, setDriverStatus, close: async () => {} };
}
