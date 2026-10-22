import { buildApp } from './app.js';
import { connectOrderPg } from './repo.pg.js';
import { createClients } from './client.js';
import { createOrderSaga } from './orchestrator.js';

import { connectPlatformStore } from './platform-store.js';
const platformStore = await connectPlatformStore(process.env);
const port = Number(process.env.PORT_ORDER || 3000);
const captureBeforeAssign = process.env.SAGA_CAPTURE_BEFORE_ASSIGN === '1';

const repo = await connectOrderPg(process.env);
const clients = createClients({
  menuUrl: process.env.MENU_URL || 'http://localhost:3001',
  paymentUrl: process.env.PAYMENT_URL || 'http://localhost:3002',
  dispatchUrl: process.env.DISPATCH_URL || 'http://localhost:3003',
});
const saga = createOrderSaga({ repo, clients, logger: (e) => console.log('[saga]', e) });
const app = buildApp({ repo, saga, captureBeforeAssign, platform: { store: platformStore, env: process.env } });
await app.listen({ port, host: '0.0.0.0' });
console.log(`order service on :${port} (captureBeforeAssign=${captureBeforeAssign})`);

// Crash recovery: resume any saga left non-terminal by a previous process.
const resumed = await saga.resumeActive({
  captureBeforeAssign,
  ordersById: (id) => repo.getOrder(id),
});
if (resumed.length) console.log('resumed sagas:', resumed);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => { await app.close(); await repo.close(); await platformStore.close(); process.exit(0); });
}
