/** Seed menu data (MongoDB) and demo drivers (Postgres). Usage: npm run seed */
const MENU_URL = process.env.MENU_URL || 'http://localhost:3001';
const DISPATCH_URL = process.env.DISPATCH_URL || 'http://localhost:3003';
const { menuItems, stockLevels } = await import('../services/menu/src/seed-data.js');
const { connectMongo } = await import('../services/menu/src/repo.mongo.js');

const repo = await connectMongo(process.env.MONGODB_URI || 'mongodb://localhost:27017/menus?replicaSet=rs0&directConnection=true');
await repo.seed({ menuItems, stockLevels });
await repo.close();
console.log(`seeded ${menuItems.length} menu items, ${stockLevels.length} stock rows -> ${MENU_URL}`);

const drivers = [
  { name: 'Aarav', lat: 18.4640, lng: 73.8685 },
  { name: 'Ishaan', lat: 18.4700, lng: 73.8750 },
  { name: 'Meera', lat: 18.4580, lng: 73.8620 },
];
const res = await fetch(`${DISPATCH_URL}/debug/seed-drivers`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ drivers }),
});
console.log('drivers seeded:', res.ok ? 'ok' : `FAILED (${res.status}) - is DEV_TOGGLES=1 set on dispatch?`);
