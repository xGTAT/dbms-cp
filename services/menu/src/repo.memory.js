/**
 * In-memory stand-in implementing the same contract as repo.mongo.js.
 * Used by tests and offline runs; keeps the same guard semantics
 * (never reserve more than onHand - reserved) without a database.
 */
import { outOfStock, notFound } from './errors.js';
import { priceLine, aggregateStock } from './pricing.js';

export function makeMemoryRepo() {
  const items = new Map();
  const stock = new Map();
  const reservations = new Map();
  const summaries = new Map();
  const restaurants = new Map();

  async function seed({ menuItems, stockLevels, restaurants: rs }) {
    restaurants.clear();
    for (const r of rs || []) restaurants.set(r._id, structuredClone(r));
    items.clear(); stock.clear(); reservations.clear(); summaries.clear();
    for (const i of menuItems || []) items.set(i._id, structuredClone(i));
    for (const s of stockLevels || []) stock.set(s._id, { ...s, reserved: s.reserved || 0 });
  }

  async function getMenu(restaurantId) {
    return [...items.values()].filter((i) => i.restaurantId === restaurantId);
  }

  async function getStockLevels() { return [...stock.values()]; }

  async function priceOrderLines(lines) {
    const pricedLines = [];
    let totalMinor = 0;
    for (const line of lines) {
      const priced = priceLine(items.get(line.itemId), line);
      pricedLines.push({ ...line, ...priced });
      totalMinor += priced.unitMinor * line.qty;
    }
    return { pricedLines, totalMinor };
  }

  async function reserveStock({ orderId, lines }) {
    if (summaries.has(orderId)) {
      const s = summaries.get(orderId);
      return { totalMinor: s.totalMinor, reservations: s.needed, replayed: true };
    }
    const priced = await priceOrderLines(lines);
    const needed = aggregateStock(priced.pricedLines);
    for (const { stockId, qty } of needed) {
      const row = stock.get(stockId);
      const available = row ? row.onHand - row.reserved : 0;
      if (available < qty) throw outOfStock(`${stockId} cannot cover qty ${qty}`);
    }
    for (const { stockId, qty } of needed) {
      stock.get(stockId).reserved += qty;
      reservations.set(`reservation_${orderId}_${stockId}`, {
        orderId, stockId, qty, status: 'RESERVED',
        expiresAt: new Date(Date.now() + 900_000),
      });
    }
    summaries.set(orderId, { totalMinor: priced.totalMinor, needed });
    return { totalMinor: priced.totalMinor, reservations: needed, replayed: false };
  }

  async function releaseStock({ orderId }) {
    let released = 0;
    for (const r of reservations.values()) {
      if (r.orderId === orderId && r.status === 'RESERVED') {
        r.status = 'RELEASED';
        stock.get(r.stockId).reserved -= r.qty;
        released += 1;
      }
    }
    return { released };
  }

  async function consumeStock({ orderId }) {
    for (const r of reservations.values()) if (r.orderId===orderId && r.status==='RESERVED') {
      r.status='CONSUMED'; stock.get(r.stockId).reserved-=r.qty; stock.get(r.stockId).onHand-=r.qty;
    }
    return {ok:true};
  }
  async function setStock({ stockId, onHand }) {
    const row = stock.get(stockId);
    if (!row) throw notFound(`no stock row ${stockId}`);
    row.onHand = onHand;
    return { ...row };
  }
  async function listRestaurants() { return [...restaurants.values()].filter((r) => r.status !== 'hidden').map((r) => structuredClone(r)); }
  async function getRestaurant(id) { const r = restaurants.get(id); return r ? structuredClone(r) : null; }
  async function putRestaurant(r) { restaurants.set(r._id, structuredClone(r)); return structuredClone(r); }
  async function putItem(i) { items.set(i._id, structuredClone(i)); return structuredClone(i); }
  async function getItem(id) { const i = items.get(id); return i ? structuredClone(i) : null; }
  async function removeItem(id) { items.delete(id); return { ok: true }; }
  return { listRestaurants, getRestaurant, putRestaurant, putItem, getItem, removeItem, seed, getMenu, getStockLevels, reserveStock, releaseStock, priceOrderLines, consumeStock, setStock, close: async () => {} };
}
