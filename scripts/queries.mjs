/**
 * Showcase queries for the DBMS CP evaluator. Run with services healthy:
 *   node --env-file=.env scripts/queries.mjs
 * Each section prints the SQL (or pipeline) and its result. Read-only.
 */
import pg from 'pg';
import mysql from 'mysql2/promise';
import { MongoClient } from 'mongodb';

const env = process.env;
const pgOrder = new pg.Pool({ host: env.PGHOST || 'localhost', port: Number(env.PGPORT || 5432), user: env.PGUSER || 'postgres', password: env.PGPASSWORD || 'postgres_dev_pw', database: env.PGDATABASE_ORDER || 'orders' });
const pgDispatch = new pg.Pool({ host: env.PGHOST || 'localhost', port: Number(env.PGPORT || 5432), user: env.PGUSER || 'postgres', password: env.PGPASSWORD || 'postgres_dev_pw', database: env.PGDATABASE_DISPATCH || 'dispatch' });
const my = await mysql.createPool({ host: env.MYSQL_HOST || 'localhost', port: Number(env.MYSQL_PORT || 3307), user: env.MYSQL_USER || 'payment', password: env.MYSQL_PASSWORD || 'payment_dev_pw', database: env.MYSQL_DATABASE || 'payments' });
const mongo = new MongoClient(env.MONGODB_URI || 'mongodb://localhost:27018/menus?replicaSet=rs0&directConnection=true');
await mongo.connect();
const menus = mongo.db('menus');

async function show(title, sql, run) {
  console.log(`\n=== ${title} ===\n${sql}`);
  const rows = await run();
  console.dir(rows, { depth: 6, colors: false, maxArrayLength: 12 });
}

// 1. Polymorphic catalog in one collection (MongoDB): pizzas and drinks with
//    different shapes side by side.
await show('Q1. Menu catalog: one polymorphic collection (MongoDB)',
  `db.menu_items.find({ restaurantId: 'rest_42' }, { projection: { _id: 1, name: 1, type: 1, priceMinor: 1 } })`,
  async () => menus.collection('menu_items').find({ restaurantId: 'rest_42' }).project({ name: 1, type: 1, priceMinor: 1 }).toArray());

// 2. Aggregation pipeline: average item price per type (MongoDB).
await show('Q2. Average price per item type (MongoDB aggregation)',
  `db.menu_items.aggregate([{ $match: { restaurantId: 'rest_42' } }, { $group: { _id: '$type', items: { $count: {} }, avgPriceMinor: { $avg: '$priceMinor' } } }, { $sort: { avgPriceMinor: -1 } }])`,
  async () => menus.collection('menu_items').aggregate([
    { $match: { restaurantId: 'rest_42' } },
    { $group: { _id: '$type', items: { $count: {} }, avgPriceMinor: { $avg: '$priceMinor' } } },
    { $sort: { avgPriceMinor: -1 } },
  ]).toArray());

// 3. Low-stock reorder report (MongoDB, stock subdocuments).
await show('Q3. Stock at or below threshold: reorder report (MongoDB)',
  `db.stock.find({ $expr: { $lte: ['$onHand', '$threshold'] } })`,
  async () => menus.collection('stock').find({ $expr: { $lte: ['$onHand', '$threshold'] } }).toArray());

// 4. Order lifecycle timeline written by the trigger (Postgres).
await show('Q4. Order status timeline from order_status_history (Postgres, written by trigger)',
  `SELECT order_id, old_status, new_status, changed_at FROM order_status_history ORDER BY changed_at DESC LIMIT 20;`,
  async () => (await pgOrder.query(`SELECT order_id, old_status, new_status, changed_at FROM order_status_history ORDER BY changed_at DESC LIMIT 20`)).rows);

// 5. Saga health across all orders, via the view (Postgres).
await show('Q5. Saga states at a glance: how many stuck / cancelled / completed (Postgres view v_saga_summary)',
  `SELECT * FROM v_saga_summary ORDER BY last_transition DESC;`,
  async () => (await pgOrder.query(`SELECT * FROM v_saga_summary ORDER BY last_transition DESC`)).rows);

// 6. Revenue per status with a running-total window function (Postgres).
await show('Q6. Order value by status with running total (Postgres window function)',
  `SELECT status, COUNT(*) AS orders, SUM(amount_minor) AS total_minor,
          SUM(SUM(amount_minor)) OVER (ORDER BY status) AS running_minor
   FROM orders GROUP BY status ORDER BY status;`,
  async () => (await pgOrder.query(`SELECT status, COUNT(*) AS orders, SUM(amount_minor) AS total_minor, SUM(SUM(amount_minor)) OVER (ORDER BY status) AS running_minor FROM orders GROUP BY status ORDER BY status`)).rows);

// 7. Payment lifecycle per order, via the MySQL view (hold -> capture/void/refund).
await show('Q7. Holds, captures, voids and refunds per order (MySQL view v_ledger_totals)',
  `SELECT * FROM v_ledger_totals ORDER BY order_id DESC LIMIT 20;`,
  async () => (await my.query(`SELECT * FROM v_ledger_totals ORDER BY order_id DESC LIMIT 20`))[0]);

// 8. Daily money movement: conditional aggregation over the append-only ledger (MySQL).
await show('Q8. Daily captured vs refunded totals (MySQL conditional aggregation)',
  `SELECT DATE(created_at) AS day,
          SUM(CASE WHEN kind = 'CAPTURE' THEN amount_minor ELSE 0 END) AS captured_minor,
          SUM(CASE WHEN kind = 'REFUND'  THEN amount_minor ELSE 0 END) AS refunded_minor,
          SUM(CASE WHEN kind = 'VOID'    THEN amount_minor ELSE 0 END) AS voided_minor
   FROM ledger_entry GROUP BY DATE(created_at) ORDER BY day DESC;`,
  async () => (await my.query(`SELECT DATE(created_at) AS day, SUM(CASE WHEN kind = 'CAPTURE' THEN amount_minor ELSE 0 END) AS captured_minor, SUM(CASE WHEN kind = 'REFUND' THEN amount_minor ELSE 0 END) AS refunded_minor, SUM(CASE WHEN kind = 'VOID' THEN amount_minor ELSE 0 END) AS voided_minor FROM ledger_entry GROUP BY DATE(created_at) ORDER BY day DESC`))[0]);

// 9. Nearest available drivers to the kitchen, PostGIS geography distance (Postgres).
await show('Q9. Available drivers by distance from the kitchen (Postgres + PostGIS)',
  `SELECT name, status, ROUND(ST_Distance(last_location, ST_MakePoint(${Number(env.PICKUP_LNG || 73.8681)}, ${Number(env.PICKUP_LAT || 18.4636)})::geography)) AS dist_m
   FROM driver WHERE status = 'AVAILABLE' AND last_location IS NOT NULL ORDER BY last_location <-> ST_MakePoint(...)::geography LIMIT 5;`,
  async () => (await pgDispatch.query(
    `SELECT name, status, ROUND(ST_Distance(last_location, ST_MakePoint($1, $2)::geography)) AS dist_m
     FROM driver WHERE status = 'AVAILABLE' AND last_location IS NOT NULL
     ORDER BY last_location <-> ST_MakePoint($1, $2)::geography LIMIT 5`,
    [Number(env.PICKUP_LNG || 73.8681), Number(env.PICKUP_LAT || 18.4636)])).rows);

// 10. Driver workload and completed deliveries, via the view (Postgres).
await show('Q10. Driver workload (Postgres view v_driver_load)',
  `SELECT * FROM v_driver_load ORDER BY active_assignments DESC;`,
  async () => (await pgDispatch.query(`SELECT * FROM v_driver_load ORDER BY active_assignments DESC`)).rows);

// 11. Federation: one order's money trail across two databases (app-level join).
await show('Q11. One order across two databases: order row (Postgres) + ledger (MySQL)',
  `-- pg:   SELECT order_id, status, amount_minor FROM orders ORDER BY created_at DESC LIMIT 1;
-- mysql: SELECT kind, amount_minor, created_at FROM ledger_entry le JOIN payment p USING (payment_id) WHERE p.order_id = ?;`,
  async () => {
    const [order] = (await pgOrder.query(`SELECT order_id, status, amount_minor FROM orders ORDER BY created_at DESC LIMIT 1`)).rows;
    if (!order) return 'No orders yet.';
    const ledger = (await my.query(`SELECT le.kind, le.amount_minor, le.created_at FROM ledger_entry le JOIN payment p USING (payment_id) WHERE p.order_id = ? ORDER BY le.created_at`, [order.order_id]))[0];
    return { order, ledger };
  });

await pgOrder.end();
await pgDispatch.end();
await my.end();
await mongo.close();
console.log('\nAll showcase queries ran.');
