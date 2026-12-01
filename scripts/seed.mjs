/** Non-destructive bootstrap for local operators. Run with services healthy. */
import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
import { connectMongo } from '../services/menu/src/repo.mongo.js';
import { menuItems, allMenuItems, stockLevels, drivers, restaurants } from '../services/menu/src/seed-data.js';
import { connectPg } from '../services/dispatch/src/repo.pg.js';
import { connectPlatformStore } from '../services/order/src/platform-store.js';
const scrypt = promisify(scryptCb);

const menu=await connectMongo(process.env.MONGODB_URI || 'mongodb://localhost:27017/menus?replicaSet=rs0&directConnection=true');
try {
  if ((await menu.getMenu('rest_42')).length) console.log('Menu already exists; left unchanged.');
  else { await menu.seed({menuItems,stockLevels}); console.log(`Catalog inserted: ${menuItems.length} items, ${stockLevels.length} stock rows.`); }
  // Listed places are refreshed from the catalog on every run; the house kitchen is only created when missing.
  for (const r of restaurants) if (r.kind === 'listed' || !(await menu.getRestaurant(r._id))) await menu.putRestaurant(r);
  const retired = ['rest_dominos', 'rest_pizza_hut', 'rest_vaishali', 'rest_goodluck', 'rest_roopali', 'rest_wadeshwar', 'rest_burger_king', 'rest_mcdonalds', 'rest_subway'];
  for (const id of retired) { const r = await menu.getRestaurant(id); if (r && r.status !== 'hidden') await menu.putRestaurant({ ...r, status: 'hidden' }); }
  const wanted = new Set(allMenuItems().map((i) => i._id));
  for (const id of [...restaurants.filter((r) => r.kind === 'listed').map((r) => r._id), ...retired]) for (const it of await menu.getMenu(id)) if (!wanted.has(it._id)) await menu.removeItem(it._id);
  const listedIds = new Set(restaurants.filter((r) => r.kind === 'listed').map((r) => r._id));
  for (const it of allMenuItems()) if (listedIds.has(it.restaurantId) || !(await menu.getItem(it._id))) await menu.putItem(it);
} finally { await menu.close(); }

const dispatch=await connectPg(process.env);
try {
 if ((await dispatch.listDrivers()).length) console.log('Drivers already exist; left unchanged.');
 else {
  await dispatch.seedDrivers(drivers);
  console.log(`Delivery partners inserted: ${drivers.map(d=>d.name).join(', ')}.`);
 }
} finally { await dispatch.close(); }

// Kitchen workspace accounts (roles: admin / kitchen / driver). The PINs are
// local-demo defaults - change them through the database before any launch.
const store=await connectPlatformStore(process.env);
try {
  const operators=[
    { key:'asha',  name:'Asha',  role:'admin',   pin:process.env.SEED_ADMIN_PIN   || '4170' },
    { key:'rohan', name:'Rohan', role:'kitchen', pin:process.env.SEED_KITCHEN_PIN || '2256' },
    { key:'vikas', name:'Vikas', role:'driver',  pin:process.env.SEED_DRIVER_PIN  || '8873' },
  ];
  for (const op of operators) {
    if (await store.get('operator',op.key)) { console.log(`Operator ${op.name} exists; left unchanged.`); continue; }
    const salt=randomBytes(16).toString('hex');
    const hash=(await scrypt(op.pin,salt,64)).toString('hex');
    await store.insert('operator',op.key,{id:op.key,name:op.name,role:op.role,salt,hash,createdAt:new Date().toISOString()});
    console.log(`Operator inserted: ${op.name} (${op.role}).`);
  }
} finally { await store.close(); }

