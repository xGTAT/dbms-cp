import pg from 'pg';

// Atomic create-if-absent plus compare-and-set provide the same persistence
// contract in tests and PostgreSQL. Customer secrets never leave this store.
export function memoryPlatformStore() {
  const rows = new Map();
  return {
    async get(kind, id) { return structuredClone(rows.get(`${kind}:${id}`) ?? null); },
    async put(kind, id, value) { rows.set(`${kind}:${id}`, structuredClone(value)); },
    async insert(kind, id, value) { const k = `${kind}:${id}`; if (rows.has(k)) return false; rows.set(k, structuredClone(value)); return true; },
    async cas(kind, id, expected, value) { const k = `${kind}:${id}`; if (JSON.stringify(rows.get(k)) !== JSON.stringify(expected)) return false; rows.set(k, structuredClone(value)); return true; },
    async list(kind) { return [...rows.entries()].filter(([k]) => k.startsWith(`${kind}:`)).map(([,v]) => structuredClone(v)); },
    async remove(kind, id) { rows.delete(`${kind}:${id}`); },
    async close() {},
  };
}
export async function connectPlatformStore(env) {
  const pool = new pg.Pool({ host: env.PGHOST, port: Number(env.PGPORT || 5432), user: env.PGUSER || 'postgres', password: env.PGPASSWORD, database: env.PGDATABASE_ORDER || 'orders', max: 10 });
  await pool.query(`CREATE TABLE IF NOT EXISTS platform_record (kind text NOT NULL, id text NOT NULL, value jsonb NOT NULL, PRIMARY KEY(kind,id))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS platform_customer_idx ON platform_record ((value->>'customerId'), (value->>'createdAt') DESC) WHERE kind='checkout'`);
  return {
    async get(kind,id) { return (await pool.query('SELECT value FROM platform_record WHERE kind=$1 AND id=$2',[kind,id])).rows[0]?.value ?? null; },
    async put(kind,id,value) { await pool.query('INSERT INTO platform_record VALUES ($1,$2,$3) ON CONFLICT(kind,id) DO UPDATE SET value=EXCLUDED.value',[kind,id,value]); },
    async insert(kind,id,value) { return (await pool.query('INSERT INTO platform_record VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',[kind,id,value])).rowCount === 1; },
    async cas(kind,id,expected,value) { return (await pool.query('UPDATE platform_record SET value=$4 WHERE kind=$1 AND id=$2 AND value=$3::jsonb RETURNING id',[kind,id,expected,value])).rowCount === 1; },
    async list(kind) { return (await pool.query('SELECT value FROM platform_record WHERE kind=$1 ORDER BY id LIMIT 1000',[kind])).rows.map(r=>r.value); },
    async customerOrders(customerId) { return (await pool.query("SELECT value FROM platform_record WHERE kind='checkout' AND value->>'customerId'=$1 ORDER BY value->>'createdAt' DESC LIMIT 100",[customerId])).rows.map(r=>r.value); },
    async recentOrders() { return (await pool.query("SELECT value FROM platform_record WHERE kind='checkout' ORDER BY value->>'createdAt' DESC LIMIT 200")).rows.map(r=>r.value); },
    async remove(kind,id) { await pool.query('DELETE FROM platform_record WHERE kind=$1 AND id=$2',[kind,id]); },
    close: () => pool.end(),
  };
}
