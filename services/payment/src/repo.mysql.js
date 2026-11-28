/**
 * MySQL repository for the payment service. Every public method is ONE local
 * ACID transaction: business row + append-only ledger entry + processed
 * command marker commit or roll back together. The gateway call happens
 * BEFORE the transaction opens (never hold row locks across network IO).
 */
import mysql from 'mysql2/promise';
import { conflict, notFound, declinedErr } from './errors.js';

export async function connectMysql(env = process.env) {
  const pool = mysql.createPool({
    host: env.MYSQL_HOST || 'localhost',
    port: Number(env.MYSQL_PORT || 3306),
    user: env.MYSQL_USER || 'payment',
    password: env.MYSQL_PASSWORD || 'payment_dev_pw',
    database: env.MYSQL_DATABASE || 'payments',
    waitForConnections: true,
    connectionLimit: 10,
  });
  return makeMysqlRepo({ pool, gateway: env.__gateway });
}

export function makeMysqlRepo({ pool, gateway }) {
  async function getPayment(orderId) {
    const [rows] = await pool.query('SELECT * FROM payment WHERE order_id = ?', [orderId]);
    if (!rows[0]) throw notFound(`no payment for order ${orderId}`);
    const [ledger] = await pool.query(
      'SELECT kind, amount_minor, created_at FROM ledger_entry WHERE payment_id = ? ORDER BY entry_id',
      [rows[0].payment_id],
    );
    return { ...rows[0], ledger };
  }

  async function authorize({ orderId, customerId, amountMinor, currency = 'INR', cardToken }) {
    const [existing] = await pool.query('SELECT * FROM payment WHERE order_id = ?', [orderId]);
    if (existing[0]) return { ...existing[0], replayed: true };

    const verdict = gateway.decide(cardToken, amountMinor);
    if (!verdict.approved) throw declinedErr(verdict.code);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('INSERT INTO processed_command (idempotency_key) VALUES (?)', [`${orderId}:AUTHORIZE_PAYMENT:DO`]);
      const [r] = await conn.query(
        'INSERT INTO payment (order_id, customer_id, amount_minor, currency, status, gateway_ref) VALUES (?,?,?,?,?,?)',
        [orderId, customerId, amountMinor, currency, 'AUTHORIZED', verdict.gatewayRef],
      );
      await conn.query(
        'INSERT INTO ledger_entry (payment_id, kind, amount_minor) VALUES (?,?,?)',
        [r.insertId, 'AUTH', amountMinor],
      );
      await conn.commit();
      return { payment_id: r.insertId, order_id: orderId, status: 'AUTHORIZED', amount_minor: amountMinor, gateway_ref: verdict.gatewayRef, replayed: false };
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (err.code === 'ER_DUP_ENTRY') {
        const [rows] = await pool.query('SELECT * FROM payment WHERE order_id = ?', [orderId]);
        if (rows[0]) return { ...rows[0], replayed: true };
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async function transition({ orderId, from, to, kind, stepKey }) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query('SELECT * FROM payment WHERE order_id = ? FOR UPDATE', [orderId]);
      const p = rows[0];
      if (!p) throw notFound(`no payment for order ${orderId}`);
      if (p.status === to) {
        await conn.commit();
        return { ...p, replayed: true };
      }
      if (p.status !== from) {
        throw conflict(`cannot ${kind.toLowerCase()} a payment in status ${p.status}`);
      }
      await conn.query('INSERT INTO processed_command (idempotency_key) VALUES (?)', [`${orderId}:${stepKey}`]);
      await conn.query('UPDATE payment SET status = ? WHERE payment_id = ?', [to, p.payment_id]);
      await conn.query('INSERT INTO ledger_entry (payment_id, kind, amount_minor) VALUES (?,?,?)', [p.payment_id, kind, p.amount_minor]);
      await conn.commit();
      return { ...p, status: to, replayed: false };
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }

  const capture = ({ orderId }) => transition({ orderId, from: 'AUTHORIZED', to: 'CAPTURED', kind: 'CAPTURE', stepKey: 'CAPTURE_PAYMENT:DO' });
  const voidAuthorization = ({ orderId }) => transition({ orderId, from: 'AUTHORIZED', to: 'VOIDED', kind: 'VOID', stepKey: 'AUTHORIZE_PAYMENT:UNDO' });
  const refund = ({ orderId }) => transition({ orderId, from: 'CAPTURED', to: 'REFUNDED', kind: 'REFUND', stepKey: 'CAPTURE_PAYMENT:UNDO' });

  /** Recent payments with their ledger entries, newest first (admin view). */
  async function listPayments(limit = 100) {
    const [rows] = await pool.query('SELECT * FROM payment ORDER BY payment_id DESC LIMIT ?', [limit]);
    const out = [];
    for (const p of rows) {
      const [ledger] = await pool.query(
        'SELECT kind, amount_minor, created_at FROM ledger_entry WHERE payment_id = ? ORDER BY entry_id',
        [p.payment_id],
      );
      out.push({ ...p, ledger });
    }
    return out;
  }

  return { getPayment, authorize, capture, voidAuthorization, refund, listPayments, close: () => pool.end() };
}
