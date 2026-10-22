import { createLogger } from '../../../packages/logging/index.js';
const log = createLogger('dispatch');
import { buildApp } from './app.js';
import { connectPg } from './repo.pg.js';
import { createRealtime } from './realtime.js';

const port = Number(process.env.PORT_DISPATCH || 3003);
const repo = await connectPg(process.env, 'PGDATABASE_DISPATCH');
const realtime = createRealtime(process.env);
const app = buildApp({ log, repo, realtime, devToggles: process.env.DEV_TOGGLES === '1' });
await app.listen({ port, host: '0.0.0.0' });
realtime.attach(app.server);
console.log(`dispatch service on :${port} (realtime: ${realtime.mode})`);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => { await app.close(); await realtime.close(); await repo.close(); process.exit(0); });
}
