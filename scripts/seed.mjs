/** Non-destructive bootstrap for local operators. Run with services healthy. */
import { connectMongo } from '../services/menu/src/repo.mongo.js';
import { menuItems, stockLevels } from '../services/menu/src/seed-data.js';
import { connectPg } from '../services/dispatch/src/repo.pg.js';
const menu=await connectMongo(process.env.MONGODB_URI || 'mongodb://localhost:27017/menus?replicaSet=rs0&directConnection=true');
try {
  if ((await menu.getMenu('rest_42')).length) console.log('Menu already exists; left unchanged.');
  else { await menu.seed({menuItems,stockLevels}); console.log('Starter menu inserted. Replace with your real catalog before launch.'); }
} finally { await menu.close(); }
const dispatch=await connectPg(process.env);
try {
 if ((await dispatch.listDrivers()).length) console.log('Drivers already exist; left unchanged.');
 else if (process.env.SEED_EXAMPLE_DRIVERS==='1') {
  await dispatch.seedDrivers([{name:'Example delivery partner',lat:18.4640,lng:73.8685}]);
  console.log('Example driver inserted for local testing only.');
 } else console.log('No drivers inserted. Set up real drivers through your private database.');
} finally { await dispatch.close(); }
