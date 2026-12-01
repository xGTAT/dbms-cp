import { protectInternal } from '../../../packages/security/index.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { ApiError } from './errors.js';

const bad = (m) => new ApiError(400, 'BAD_REQUEST', m);
const str = (v, min, max, label) => { if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw bad(`${label} must be ${min}-${max} characters`); return v.trim(); };
const opt = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const photo = (v) => { if (v == null || v === '') return ''; if (typeof v !== 'string' || v.length > 420000 || !/^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+|\/assets\/[\w./-]+|https:\/\/[\w./%~?=&-]+)$/.test(v)) throw bad('Photo must be a JPEG, PNG or WebP image under 300 KB'); return v; };
export function cleanRestaurant(b) {
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) throw bad('Valid map coordinates are required');
  const prep = Number(b.prepMinutes ?? 25);
  if (!Number.isInteger(prep) || prep < 5 || prep > 120) throw bad('Preparation time must be 5-120 minutes');
  return {
    _id: str(b._id, 3, 60, 'id'),
    name: str(b.name, 2, 80, 'Name'),
    cuisine: [].concat(b.cuisine || []).map((c) => opt(c, 30)).filter(Boolean).slice(0, 5),
    area: str(b.area, 2, 60, 'Area'),
    address: str(b.address, 8, 300, 'Address'),
    phone: /^\+?[\d ()-]{8,20}$/.test(b.phone || '') ? b.phone : (() => { throw bad('Enter a valid phone number'); })(),
    description: opt(b.description, 280),
    veg: b.veg === true,
    prepMinutes: prep,
    lat, lng,
    image: photo(b.image),
    imageCredit: opt(b.imageCredit, 200),
    logo: photo(b.logo),
    kind: ['house', 'listed', 'business'].includes(b.kind) ? b.kind : 'business',
    owner: opt(b.owner, 200),
    status: b.status === 'hidden' ? 'hidden' : 'live',
    createdAt: opt(b.createdAt, 40) || new Date().toISOString(),
  };
}
export function cleanItem(b) {
  const price = Number(b.basePrice);
  if (!Number.isInteger(price) || price < 100 || price > 10000000) throw bad('Price must be between 1 and 100000 rupees');
  const tags = [].concat(b.tags || []).filter((t) => ['veg', 'non-veg', 'egg', 'spicy', 'bestseller'].includes(t)).slice(0, 4);
  return {
    _id: str(b._id, 3, 80, 'id'), restaurantId: str(b.restaurantId, 3, 60, 'restaurantId'),
    type: 'dish', name: str(b.name, 2, 80, 'Name'), category: str(b.category || 'Menu', 2, 40, 'Category'),
    description: opt(b.description, 200), basePrice: price, currency: 'INR', available: b.available !== false,
    tags, image: photo(b.image),
  };
}
export function buildApp({ repo, devToggles = false, log = null }) {
  const app = Fastify({ logger: false, bodyLimit: 600000 });
  protectInternal(app);
  app.register(cors, { origin: false });
  const toggles = { failReserve: null };

  app.setErrorHandler((err, _req, reply) => {
    if (!(err instanceof ApiError)) log?.error('request.failed',{url:_req.url,err}); else log?.debug('request.rejected',{url:_req.url,code:err.code,message:err.message});
    if (err instanceof ApiError) {
      return reply.status(err.status).send({ error: err.code, message: err.message });
    }
    return reply.status(500).send({ error: 'INTERNAL', message: 'Service could not complete the request' });
  });

  app.get('/health', async () => ({ ok: true, service: 'menu' }));

  app.get('/menus/:restaurantId', async (req) => ({
    restaurantId: req.params.restaurantId,
    items: await repo.getMenu(req.params.restaurantId),
  }));

  // Diet comes from the actual dishes: a place serving both veg and non-veg (or
  // egg) dishes is mixed, not non-veg. With no tagged dishes on record, fall
  // back to the owner-set pure-veg flag.
  const dietOf = (items) => {
    let v = false, n = false;
    for (const i of items) {
      if (i.available === false) continue;
      const t = i.tags || [];
      if (t.includes('non-veg') || t.includes('egg')) n = true; else if (t.includes('veg')) v = true;
    }
    return v && n ? 'mixed' : n ? 'non-veg' : v ? 'veg' : null;
  };
  app.get('/restaurants', async () => {
    const list = await repo.listRestaurants();
    return { restaurants: await Promise.all(list.map(async (r) => { const items = await repo.getMenu(r._id); return { ...r, itemCount: items.filter((i) => i.available !== false).length, diet: dietOf(items) || (r.veg ? 'veg' : 'non-veg') }; })) };
  });
  app.get('/restaurants/:id', async (req) => {
    const restaurant = await repo.getRestaurant(req.params.id);
    if (!restaurant) throw new ApiError(404, 'NOT_FOUND', 'Restaurant not found');
    const items = await repo.getMenu(req.params.id);
    return { restaurant: { ...restaurant, diet: dietOf(items) || (restaurant.veg ? 'veg' : 'non-veg') }, items };
  });
  app.post('/commands/restaurant-put', async (req) => {
    const r = cleanRestaurant(req.body || {});
    const old = await repo.getRestaurant(r._id);
    return { restaurant: await repo.putRestaurant({ ...(old || {}), ...r }) };
  });
  app.post('/commands/item-put', async (req) => {
    const i = cleanItem(req.body || {});
    if (!(await repo.getRestaurant(i.restaurantId))) throw new ApiError(404, 'NOT_FOUND', 'Restaurant not found');
    const old = await repo.getItem(i._id);
    if (old && old.restaurantId !== i.restaurantId) throw new ApiError(409, 'CONFLICT', 'Item belongs to another restaurant');
    return { item: await repo.putItem({ ...(old || {}), ...i }) };
  });
  app.post('/commands/item-remove', async (req) => {
    const { itemId, restaurantId } = req.body || {};
    const old = await repo.getItem(itemId);
    if (!old || old.restaurantId !== restaurantId) throw new ApiError(404, 'NOT_FOUND', 'Item not found');
    return repo.removeItem(itemId);
  });

  app.get('/stock', async () => ({ stock: await repo.getStockLevels() }));

  app.post('/commands/reserve', async (req) => {
    const { orderId, lines } = req.body || {};
    if (!orderId || !Array.isArray(lines) || lines.length === 0) {
      return reply400(req, 'orderId and non-empty lines[] are required');
    }
    if (toggles.failReserve) {
      const code = toggles.failReserve;
      toggles.failReserve = null;
      throw new ApiError(409, code, `injected failure: ${code}`);
    }
    return repo.reserveStock({ orderId, lines });
  });

  app.post('/commands/consume', async req => {
    if (!req.body?.orderId) throw new ApiError(400, 'BAD_REQUEST', 'orderId required');
    return repo.consumeStock({orderId:req.body.orderId});
  });
  app.post('/commands/release', async (req) => {
    const { orderId } = req.body || {};
    if (!orderId) return reply400(req, 'orderId is required');
    return repo.releaseStock({ orderId });
  });

  app.post('/commands/stock-set', async (req) => {
    const { stockId, onHand } = req.body || {};
    if (typeof stockId !== 'string' || !stockId || !Number.isInteger(onHand) || onHand < 0 || onHand > 100000) {
      return reply400(req, 'stockId and an integer onHand 0-100000 are required');
    }
    return repo.setStock({ stockId, onHand });
  });

  if (devToggles) {
    app.post('/debug/toggles', async (req) => {
      Object.assign(toggles, req.body || {});
      return { toggles };
    });
  }

  function reply400(_req, msg) { throw new ApiError(400, 'BAD_REQUEST', msg); }
  return app;
}
