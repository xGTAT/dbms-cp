/**
 * Backs up all four databases into ./backups/<timestamp>/ using the dump
 * tools inside the containers. Restore with scripts/restore.mjs <dir>.
 * Usage: node scripts/backup.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join('backups', new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
mkdirSync(dir, { recursive: true });
const run = (cmd, args) => {
  try { return execFileSync(cmd, args, { maxBuffer: 64 * 1024 * 1024 }); }
  catch (err) { console.error(`backup command failed: ${cmd} ${args.join(' ')}\n${err.stderr?.toString() || err.message}`); process.exit(1); }
};
const dc = (args) => run('docker', ['compose', 'exec', '-T', ...args]);

writeFileSync(join(dir, 'orders.sql'), dc(['postgres', 'pg_dump', '-U', 'postgres', 'orders']));
console.log('orders (Postgres) dumped');
writeFileSync(join(dir, 'dispatch.sql'), dc(['postgres', 'pg_dump', '-U', 'postgres', 'dispatch']));
console.log('dispatch (Postgres) dumped');
// Root is needed to dump the root-defined refund_payment procedure (routines).
const myRoot = process.env.MYSQL_ROOT_PASSWORD || 'root_dev_pw';
writeFileSync(join(dir, 'payments.sql'), dc(['mysql', 'mysqldump', '-uroot', `-p${myRoot}`, '--no-tablespaces', '--triggers', '--routines', 'payments']));
console.log('payments (MySQL, incl. triggers + procedure) dumped');
writeFileSync(join(dir, 'menus.json'), JSON.stringify(await (async () => {
  const out = dc(['mongo', 'mongodump', '--db', 'menus', '--archive']);
  return out.toString('base64');
})()));
console.log('menus (MongoDB archive, base64) dumped');
console.log(`Backup complete: ${dir}`);
