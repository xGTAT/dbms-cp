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

  async function createCheckout({ keyId, fingerprint, checkout, order }) {
    const conn=await pool.connect();
    try {
      await conn.query('BEGIN');
      const key=await conn.query(`INSERT INTO platform_record(kind,id,value) VALUES ('key',$1,$2) ON CONFLICT DO NOTHING RETURNING id`,[keyId,{orderId:order.orderId,fingerprint}]);
      if(!key.rowCount) { await conn.query('ROLLBACK'); return false; }
      await conn.query(`INSERT INTO platform_record(kind,id,value) VALUES ('checkout',$1,$2)`,[order.orderId,checkout]);
      await conn.query(`INSERT INTO orders(order_id,customer_id,restaurant_id,items,card_token,pickup,dropoff,status) VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING')`,[order.orderId,order.customerId,order.restaurantId,JSON.stringify(order.items),order.cardToken,order.pickup,order.dropoff]);
      // Persist STARTED before returning a successful checkout; restart can resume it.
      await conn.query(`INSERT INTO saga_instance(order_id,state) VALUES ($1,'STARTED')`,[order.orderId]);
      await conn.query('COMMIT'); return true;
    } catch(e) {await conn.query('ROLLBACK');throw e;} finally {conn.release();}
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
    await pool.query('INSERT INTO saga_instance (order_id, state) VALUES ($1, $2) ON CONFLICT(order_id) DO NOTHING', [orderId, 'STARTED']);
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

  /** Recent sagas with their orders, for the admin saga log viewer. */
  async function listSagas(limit = 200) {
    const { rows } = await pool.query(
      `SELECT s.order_id AS "orderId", s.state, s.failure_reason AS "failureReason",
              s.updated_at AS "updatedAt", o.status AS "orderStatus", o.amount_minor AS "amountMinor"
       FROM saga_instance s LEFT JOIN orders o ON o.order_id = s.order_id
       ORDER BY s.updated_at DESC LIMIT $1`, [limit]);
    return rows;
  }

  /**
   * Saga worker lease: a Postgres session-level advisory lock held for the
   * duration of fn. A restarted or second orchestrator trying the same saga
   * gets { skipped: true } instead of double-running it.
   */
  async function withSagaLock(orderId, fn) {
    const conn = await pool.connect();
    try {
      const { rows } = await conn.query('SELECT pg_try_advisory_lock(hashtext($1)) AS got', [orderId]);
      if (!rows[0].got) return { skipped: true };
      return await fn();
    } finally {
      await conn.query('SELECT pg_advisory_unlock(hashtext($1))', [orderId]).catch(() => {});
      conn.release();
    }
  }

  return {
    createOrder, createCheckout, getOrder, setOrderStatus,
    createSaga, getSaga, setState, logStep, listSteps, listActiveSagas, sagaReport,
    listSagas, withSagaLock,
    close: () => pool.end(),
  };
}
