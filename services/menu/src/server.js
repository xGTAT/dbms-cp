import { createLogger } from '../../../packages/logging/index.js';
const log = createLogger('menu');
import { buildApp } from './app.js';
import { connectMongo } from './repo.mongo.js';

const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/menus?replicaSet=rs0&directConnection=true';
const port = Number(process.env.PORT_MENU || 3001);

const repo = await connectMongo(uri);
const app = buildApp({ log, repo, devToggles: process.env.DEV_TOGGLES === '1' });
await app.listen({ port, host: '0.0.0.0' });
console.log(`menu service on :${port}`);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => { await app.close(); await repo.close(); process.exit(0); });
}
