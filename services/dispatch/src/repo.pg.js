/** Postgres repository for dispatch: nearest-driver with FOR UPDATE SKIP LOCKED. */
import pg from 'pg';
import { noDriver, notFound } from './errors.js';

export async function connectPg(env = process.env, database = 'PGDATABASE_DISPATCH') {
  const pool = new pg.Pool({
    host: env.PGHOST || 'localhost',
    port: Number(env.PGPORT || 5432),
    user: env.PGUSER || 'postgres',
    password: env.PGPASSWORD || 'postgres_dev_pw',
    database: env[database] || 'dispatch',
    max: 10,
  });
  return makePgRepo({ pool });
}

export function makePgRepo({ pool }) {
  async function seedDrivers(drivers) {
    const conn = await pool.connect();
    try {
      await conn.query('BEGIN');
      await conn.query('TRUNCATE assignment, location_history, driver');
      for (const d of drivers) {
        await conn.query(
          `INSERT INTO driver (name, status, last_location, last_seen_at)
           VALUES ($1, $2, ST_MakePoint($3, $4)::geography, now())`,
          [d.name, d.status || 'AVAILABLE', d.lng, d.lat],
        );
      }
      await conn.query('COMMIT');
    } catch (e) { await conn.query('ROLLBACK'); throw e; } finally { conn.release(); }
  }

  async function listDrivers() {
    const { rows } = await pool.query(
      `SELECT driver_id, name, status,
              ST_Y(last_location::geometry) AS lat, ST_X(last_location::geometry) AS lng
       FROM driver ORDER BY name`);
    return rows;
  }

  async function assignDriver({ orderId, pickup, radiusM = Number(process.env.DISPATCH_RADIUS_M || 30000) }) {
    const conn = await pool.connect();
    try {
      await conn.query('BEGIN');
      await conn.query('SELECT pg_advisory_xact_lock(hashtext($1))', [orderId]);
      const existing = await conn.query(`SELECT a.assignment_id, a.status, a.driver_id, d.name FROM assignment a JOIN driver d ON d.driver_id=a.driver_id WHERE a.order_id=$1`, [orderId]);
      if(existing.rows[0]) { await conn.query('COMMIT'); return {...existing.rows[0],replayed:true}; }
      // Atomic conditional UPDATE, no FOR UPDATE: a kNN GiST scan combined with
      // FOR UPDATE can fail with "attempted to lock invisible tuple" under
      // concurrent sagas. Here concurrent pickers serialize on the row lock; a
      // loser finds status no longer AVAILABLE, gets zero rows and retries with
      // a fresh pick.
      let driver = null;
      for (let attempt = 0; attempt < 5 && !driver; attempt++) {
        const { rows } = await conn.query(
          `UPDATE driver d SET status = 'BUSY'
            WHERE d.driver_id = (
              SELECT driver_id FROM driver
               WHERE status = 'AVAILABLE'
                 AND ST_DWithin(last_location, ST_MakePoint($1, $2)::geography, $3)
               ORDER BY last_location <-> ST_MakePoint($1, $2)::geography
               LIMIT 1
            ) AND d.status = 'AVAILABLE'
            RETURNING d.driver_id, d.name,
                      ST_Y(d.last_location::geometry) AS lat, ST_X(d.last_location::geometry) AS lng`,
          [pickup.lng, pickup.lat, radiusM],
        );
        driver = rows[0] || null;
      }
      if (!driver) throw noDriver();
      const ins = await conn.query(
        `INSERT INTO assignment (order_id, driver_id, status) VALUES ($1, $2, 'ASSIGNED')
         ON CONFLICT (order_id) DO NOTHING RETURNING assignment_id, status`,
        [orderId, driver.driver_id],
      );
      if (!ins.rows[0]) {
        // Replay: assignment already exists; put the driver back and report the original.
        await conn.query(`UPDATE driver SET status = 'AVAILABLE' WHERE driver_id = $1`, [driver.driver_id]);
        const { rows: existing } = await conn.query(
          `SELECT a.assignment_id, a.status, a.driver_id, d.name FROM assignment a
           JOIN driver d ON d.driver_id = a.driver_id WHERE a.order_id = $1`, [orderId]);
        await conn.query('COMMIT');
        return { ...existing[0], replayed: true };
      }
      await conn.query('COMMIT');
      return { ...ins.rows[0], driver, replayed: false };
    } catch (e) { await conn.query('ROLLBACK'); throw e; } finally { conn.release(); }
  }

  async function releaseDriver({ orderId }) {
    const conn = await pool.connect();
    try {
      await conn.query('BEGIN');
      const { rows } = await conn.query(
        `UPDATE assignment SET status = 'RELEASED'
         WHERE order_id = $1 AND status = 'ASSIGNED' RETURNING driver_id`, [orderId]);
      if (rows[0]) {
        await conn.query(`UPDATE driver SET status = 'AVAILABLE' WHERE driver_id = $1`, [rows[0].driver_id]);
      }
      await conn.query('COMMIT');
      return { released: rows.length };
    } catch (e) { await conn.query('ROLLBACK'); throw e; } finally { conn.release(); }
  }

  const SAMPLE_MS = 15_000;
  const lastSample = new Map();
  async function updateLocation({ driverId, orderId = null, lat, lng }) {
    await pool.query(
      `UPDATE driver SET last_location = ST_MakePoint($1, $2)::geography, last_seen_at = now()
       WHERE driver_id = $3`, [lng, lat, driverId]);
    const now = Date.now();
    if (!lastSample.has(driverId) || now - lastSample.get(driverId) > SAMPLE_MS) {
      lastSample.set(driverId, now);
      await pool.query(
        `INSERT INTO location_history (driver_id, order_id, pos) VALUES ($1, $2, ST_MakePoint($3, $4)::geography)`,
        [driverId, orderId, lng, lat]);
    }
  }

  async function getAssignment(orderId) {
    const { rows } = await pool.query(
      `SELECT a.assignment_id, a.order_id, a.status, a.driver_id, d.name AS driver_name
       FROM assignment a JOIN driver d ON d.driver_id = a.driver_id WHERE a.order_id = $1`, [orderId]);
    if (!rows[0]) throw notFound(`no assignment for order ${orderId}`);
    return rows[0];
  }

  /** Admin roster management: add a driver, or toggle OFFLINE/AVAILABLE. */
  async function addDriver({ name, lat, lng }) {
    const { rows } = await pool.query(
      `INSERT INTO driver (name, status, last_location, last_seen_at)
       VALUES ($1, 'AVAILABLE', ST_MakePoint($2, $3)::geography, now())
       RETURNING driver_id, name, status`,
      [name, lng, lat]);
    return rows[0];
  }

  async function setDriverStatus({ driverId, status }) {
    const { rows } = await pool.query(
      `UPDATE driver SET status = $2 WHERE driver_id = $1 AND status != 'BUSY'
       RETURNING driver_id, name, status`,
      [driverId, status]);
    if (!rows[0]) throw notFound(`no settable driver ${driverId} (missing or BUSY)`);
    return rows[0];
  }

  return { seedDrivers, listDrivers, assignDriver, releaseDriver, updateLocation, getAssignment, addDriver, setDriverStatus, close: () => pool.end() };
}
