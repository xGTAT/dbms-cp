/**
 * Restores a backup made by scripts/backup.mjs. Drops and recreates data.
 * Usage: node scripts/restore.mjs backups/<timestamp>
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) { console.error('Usage: node scripts/restore.mjs backups/<timestamp>'); process.exit(1); }
const dcIn = (args, input) => execFileSync('docker', ['compose', 'exec', '-T', ...args], { input, maxBuffer: 64 * 1024 * 1024 });

dcIn(['postgres', 'psql', '-U', 'postgres', '-c', 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;', 'orders'], '');
dcIn(['postgres', 'psql', '-U', 'postgres', 'orders'], readFileSync(join(dir, 'orders.sql')));
console.log('orders restored');
dcIn(['postgres', 'psql', '-U', 'postgres', '-c', 'DROP SCHEMA public CASCADE; CREATE SCHEMA public; CREATE EXTENSION IF NOT EXISTS postgis;', 'dispatch'], '');
dcIn(['postgres', 'psql', '-U', 'postgres', 'dispatch'], readFileSync(join(dir, 'dispatch.sql')));
console.log('dispatch restored');
// Root: the dump recreates root-defined triggers and the refund_payment procedure.
const myRoot = process.env.MYSQL_ROOT_PASSWORD || 'root_dev_pw';
dcIn(['mysql', 'mysql', '-uroot', `-p${myRoot}`, '-e', 'DROP DATABASE payments; CREATE DATABASE payments;'], '');
dcIn(['mysql', 'mysql', '-uroot', `-p${myRoot}`, 'payments'], readFileSync(join(dir, 'payments.sql')));
console.log('payments restored');
dcIn(['mongo', 'mongorestore', '--drop', '--archive'], Buffer.from(JSON.parse(readFileSync(join(dir, 'menus.json'), 'utf8')), 'base64'));
console.log('menus restored');
console.log('Restore complete.');
