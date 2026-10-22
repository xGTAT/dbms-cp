/** Postgres repository for orders + saga store (saga-core store contract). */
import pg from 'pg';
import { ApiError } from './errors.js';

export async function connectOrderPg(env = process.env) {
  const pool = new pg.Pool({
    host: env.PGHOST || 'localhost',
    port: Number(env.PGPORT || 5432),
    user: env.PGUSER || 'postgres',
    password: env.PGPASSWORD || 'postgres_dev_pw',
    database: env.PGDATABASE_ORDER || 'orders',
    max: 10,
  });
  return makeOrderPgRepo({ pool });
}

export function makeOrderPgRepo({ pool }) {
  async function createOrder(order) {
    await pool.query(
      `INSERT INTO orders (order_id, customer_id, restaurant_id, items, card_token, pickup, dropoff, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING')`,
      [order.orderId, order.customerId, order.restaurantId,
       JSON.stringify(order.items), order.cardToken,
       JSON.stringify(order.pickup), JSON.stringify(order.dropoff)],
    );
  }

  async function getOrder(orderId) {
    const { rows } = await pool.query('SELECT * FROM orders WHERE order_id = $1', [orderId]);
    if (!rows[0]) throw new ApiError(404, 'NOT_FOUND', `no order ${orderId}`);
    return rows[0];
  }

  /** Status update + outbox event in ONE transaction. */
  async function setOrderStatus(orderId, status, failureReason = null, amountMinor = null) {
    const conn = await pool.connect();
    try {
      await conn.query('BEGIN');
      await conn.query(
        `UPDATE orders SET status=$2, failure_reason=$3, updated_at=now(),
           amount_minor = COALESCE($4, amount_minor)
         WHERE order_id=$1`,
        [orderId, status, failureReason, amountMinor],
      );
      await conn.query(
        `INSERT INTO outbox (topic, payload) VALUES ($1, $2)`,
        [`order.${status.toLowerCase()}`, JSON.stringify({ orderId, status, failureReason, at: new Date().toISOString() })],
      );
      await conn.query('COMMIT');
    } catch (e) { await conn.query('ROLLBACK'); throw e; } finally { conn.release(); }
  }

  // --- saga-core store contract ---
  async function createSaga(orderId) {
    await pool.query('INSERT INTO saga_instance (order_id, state) VALUES ($1, $2)', [orderId, 'STARTED']);
  }
  async function getSaga(orderId) {
    const { rows } = await pool.query('SELECT state, failure_reason AS "failureReason" FROM saga_instance WHERE order_id = $1', [orderId]);
    return rows[0] || null;
  }
  async function setState(orderId, state, failureReason = null) {
    await pool.query(
      'UPDATE saga_instance SET state=$2, failure_reason=$3, updated_at=now() WHERE order_id=$1',
      [orderId, state, failureReason],
    );
  }
  async function logStep(orderId, step, direction, status, attempt) {
    await pool.query(
      'INSERT INTO saga_step_log (saga_id, order_id, step, direction, status, attempt) VALUES ((SELECT saga_id FROM saga_instance WHERE order_id=$1), $1, $2, $3, $4, $5)',
      [orderId, step, direction, status, attempt],
    );
  }
  async function listSteps(orderId) {
    const { rows } = await pool.query(
      'SELECT step, direction, status, attempt FROM saga_step_log WHERE order_id=$1 ORDER BY id', [orderId]);
    return rows;
  }
  async function listActiveSagas() {
    const { rows } = await pool.query(
      `SELECT order_id AS "orderId" FROM saga_instance WHERE state NOT IN ('COMPLETED','CANCELLED')`);
    return rows;
  }
  async function sagaReport(orderId) {
    const saga = await getSaga(orderId);
    const steps = await listSteps(orderId);
    return { saga, steps };
  }

  return {
    createOrder, getOrder, setOrderStatus,
    createSaga, getSaga, setState, logStep, listSteps, listActiveSagas, sagaReport,
    close: () => pool.end(),
  };
}
