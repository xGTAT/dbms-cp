import { createLogger } from '../../../packages/logging/index.js';
const log = createLogger('payment');
import { buildApp } from './app.js';
import { connectMysql } from './repo.mysql.js';
import { createMockGateway } from './gateway.js';

const port = Number(process.env.PORT_PAYMENT || 3002);
const gateway = createMockGateway();
const repo = await connectMysql({ ...process.env, __gateway: gateway });
const app = buildApp({ log, repo, devToggles: process.env.DEV_TOGGLES === '1' });
await app.listen({ port, host: '0.0.0.0' });
console.log(`payment service on :${port} (mysql ${process.env.MYSQL_HOST || 'localhost'})`);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => { await app.close(); await repo.close(); process.exit(0); });
}
