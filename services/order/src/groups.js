import { randomBytes, randomUUID } from 'node:crypto';
import { priceLine } from '../../menu/src/pricing.js';

const OPEN_STAGES = new Set(['CONFIRMED', 'PREPARING']);
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
const sum = (lines) => lines.reduce((n, l) => n + l.qty * l.unitMinor, 0);

/** Live kitchen queue: counts real open orders per restaurant. */
export function createKitchenQueue({ store, repo, upstream }) {
  let cache = null;
  async function openOrders() {
    const cutoff = Date.now() - 12 * 3600 * 1000;
    const all = store.recentOrders ? await store.recentOrders() : await store.list('checkout');
    const out = [];
    for (const c of all.filter((x) => Date.parse(x.createdAt) > cutoff).slice(0, 400)) {
      const order = await repo.getOrder(c.orderId);
      if (!order || order.status !== 'CONFIRMED') continue;
      const f = await store.get('fulfillment', c.orderId);
      if (OPEN_STAGES.has(f?.stage || 'CONFIRMED')) out.push({ orderId: c.orderId, restaurantId: c.restaurantId, createdAt: c.createdAt });
    }
    return out;
  }
  const eta = (prep, ahead) => Math.ceil(prep + ahead * Math.max(2, Math.round(prep / 6)));
  async function all() {
    if (cache && Date.now() - cache.at < 4000) return cache.value;
    const [{ restaurants }, open] = await Promise.all([upstream('menu', '/restaurants'), openOrders()]);
    const queues = {};
    for (const r of restaurants) {
      const ahead = open.filter((o) => o.restaurantId === r._id).length, prepMin = r.prepMinutes || 25;
      queues[r._id] = { ahead, prepMin, etaMin: eta(prepMin, ahead) };
    }
    cache = { at: Date.now(), value: { queues } };
    return cache.value;
  }
  async function aheadOf(checkout) {
    const open = await openOrders();
    return open.filter((o) => o.restaurantId === checkout.restaurantId && o.createdAt < checkout.createdAt && o.orderId !== checkout.orderId).length;
  }
  return { all, aheadOf };
}

export function registerGroups(app, { store, current, upstream, placeOrder, present, fail, finitePoint, kitchen, restaurantId, pickup, env }) {
  async function mutate(code, fn) {
    for (let i = 0; i < 6; i++) {
      const g = await store.get('group', code);
      if (!g) throw fail(404, 'This group order was not found.');
      const next = structuredClone(g);
      const result = await fn(next);
      if (await store.cas('group', code, g, next)) return { group: next, result };
    }
    throw fail(409, 'The group just changed. Try again.');
  }
  const load = async (code) => { const g = await store.get('group', String(code || '').toUpperCase()); if (!g) throw fail(404, 'This group order was not found.'); return g; };
  const isMember = (g, user) => g.members.some((m) => m.id === user.id);
  const needMember = (g, user) => { if (!isMember(g, user)) throw fail(403, 'Join this group order first.'); };
  const needHost = (g, user) => { if (g.hostId !== user.id) throw fail(403, 'Only the host can do this.'); };

  async function view(g, user) {
    if (!isMember(g, user)) return { code: g.code, restaurantId: g.restaurantId, restaurantName: g.restaurantName, hostName: g.hostName, status: g.status, memberCount: g.members.length, member: false };
    const shares = g.members.map((m) => {
      const lines = g.lines.filter((l) => l.userId === m.id);
      return { userId: m.id, name: m.name, host: m.id === g.hostId, lines, subtotalMinor: sum(lines), paid: !!g.paid[m.id] };
    });
    let order = null;
    if (g.orderId) {
      const checkout = await store.get('checkout', g.orderId);
      if (checkout) {
        const o = await present(checkout);
        order = { orderId: o.orderId, stage: o.stage, status: o.status, driver: o.driver ? { name: o.driver.name } : null, ahead: ['CONFIRMED', 'PREPARING'].includes(o.stage) ? await kitchen.aheadOf(checkout) : 0, isHost: g.hostId === user.id };
      }
    }
    const refunded = g.status === 'CANCELLED' || order?.status === 'CANCELLED';
    const q = (await kitchen.all()).queues[g.restaurantId] || null;
    return { code: g.code, restaurantId: g.restaurantId, restaurantName: g.restaurantName, hostName: g.hostName, hostId: g.hostId, status: g.status, member: true, me: user.id, shares, totalMinor: sum(g.lines), address: g.address || null, order, refunded, queue: q, createdAt: g.createdAt };
  }

  app.post('/api/groups', async (req) => {
    const user = await current(req), rid = typeof req.body?.restaurantId === 'string' ? req.body.restaurantId : restaurantId;
    const { restaurant: rest } = await upstream('menu', `/restaurants/${encodeURIComponent(rid)}`);
    if (rest.status === 'hidden') throw fail(409, 'This restaurant is not taking orders right now.');
    const g = { code: newCode(), restaurantId: rid, restaurantName: rest.name, hostId: user.id, hostName: user.name, status: 'OPEN', round: 1, members: [{ id: user.id, name: user.name }], lines: [], paid: {}, createdAt: new Date().toISOString() };
    if (!(await store.insert('group', g.code, g))) throw fail(409, 'Try again.');
    return view(g, user);
  });
  app.get('/api/groups', async (req) => {
    const user = await current(req), cutoff = Date.now() - 24 * 3600 * 1000;
    const mine = (await store.list('group')).filter((g) => isMember(g, user) && g.status !== 'CANCELLED' && Date.parse(g.createdAt) > cutoff).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10);
    return { groups: mine.map((g) => ({ code: g.code, restaurantName: g.restaurantName, status: g.status, hostName: g.hostName, memberCount: g.members.length })) };
  });
  app.get('/api/groups/:code', async (req) => view(await load(req.params.code), await current(req)));
  app.post('/api/groups/:code/join', async (req) => {
    const user = await current(req);
    const { group } = await mutate(String(req.params.code).toUpperCase(), (g) => {
      if (isMember(g, user)) return;
      if (g.status !== 'OPEN') throw fail(409, 'This group order is no longer taking new people.');
      if (g.members.length >= 12) throw fail(409, 'This group is full.');
      g.members.push({ id: user.id, name: user.name });
    });
    return view(group, user);
  });
  app.post('/api/groups/:code/leave', async (req) => {
    const user = await current(req);
    await mutate(String(req.params.code).toUpperCase(), (g) => {
      needMember(g, user);
      if (g.hostId === user.id) throw fail(409, 'The host cannot leave. Cancel the group instead.');
      if (g.status !== 'OPEN') throw fail(409, 'You can only leave while the group is open.');
      g.members = g.members.filter((m) => m.id !== user.id); g.lines = g.lines.filter((l) => l.userId !== user.id);
    });
    return { left: true };
  });
  app.post('/api/groups/:code/lines', async (req) => {
    const user = await current(req), g0 = await load(req.params.code);
    needMember(g0, user);
    const { itemId, modifiers = [] } = req.body || {}, qty = Number(req.body?.qty ?? 1);
    if (typeof itemId !== 'string' || !Number.isInteger(qty) || qty < 1 || qty > 20 || !Array.isArray(modifiers) || modifiers.length > 12) throw fail(400, 'Check the item and quantity.');
    const { items } = await upstream('menu', `/restaurants/${encodeURIComponent(g0.restaurantId)}`);
    const item = items.find((i) => i._id === itemId);
    if (!item || item.available === false) throw fail(409, 'This item is not available.');
    let priced; try { priced = priceLine(item, { itemId, qty, modifiers }); } catch (err) { throw fail(err.status || 400, err.message); }
    const { group } = await mutate(g0.code, (g) => {
      needMember(g, user);
      if (g.status !== 'OPEN') throw fail(409, 'This group order is locked.');
      const sig = JSON.stringify({ itemId, modifiers });
      const old = g.lines.find((l) => l.userId === user.id && l.signature === sig);
      if (old) old.qty = Math.min(20, old.qty + qty);
      else { if (g.lines.length >= 60) throw fail(409, 'This group order is full.'); g.lines.push({ id: randomUUID().slice(0, 8), signature: sig, userId: user.id, itemId, modifiers, qty, name: item.name, unitMinor: priced.unitMinor, veg: (item.tags || []).includes('veg') }); }
    });
    return view(group, user);
  });
  app.put('/api/groups/:code/lines/:id', async (req) => {
    const user = await current(req), qty = Number(req.body?.qty);
    if (!Number.isInteger(qty) || qty < 0 || qty > 20) throw fail(400, 'Check the quantity.');
    const { group } = await mutate(String(req.params.code).toUpperCase(), (g) => {
      needMember(g, user);
      if (g.status !== 'OPEN') throw fail(409, 'This group order is locked.');
      const l = g.lines.find((x) => x.id === req.params.id && x.userId === user.id);
      if (!l) throw fail(404, 'That item is not in your list.');
      if (qty === 0) g.lines = g.lines.filter((x) => x !== l && x.id !== l.id); else l.qty = qty;
    });
    return view(group, user);
  });
  app.post('/api/groups/:code/lock', async (req) => {
    const user = await current(req), g0 = await load(req.params.code), a = req.body?.address;
    needHost(g0, user);
    if (!a || typeof a.line !== 'string' || a.line.trim().length < 8 || a.line.length > 300 || !/^\+?[\d ()-]{8,20}$/.test(a.phone || '') || !finitePoint(a)) throw fail(400, 'Complete the delivery address and location.');
    const { restaurant: rest } = await upstream('menu', `/restaurants/${encodeURIComponent(g0.restaurantId)}`);
    const from = g0.restaurantId === restaurantId ? pickup : { lat: rest.lat, lng: rest.lng };
    if (Math.hypot(a.lat - from.lat, (a.lng - from.lng) * Math.cos(from.lat * Math.PI / 180)) * 111000 > Number(env.DELIVERY_RADIUS_M || 10000)) throw fail(400, 'This address is outside the delivery area.');
    const { group } = await mutate(g0.code, (g) => {
      if (g.status !== 'OPEN') throw fail(409, 'This group order is already locked.');
      if (!g.lines.length) throw fail(409, 'Add at least one item first.');
      g.status = 'LOCKED'; g.round += 1; g.paid = {};
      g.address = { line: a.line.trim(), phone: a.phone, note: String(a.note || '').slice(0, 200), lat: a.lat, lng: a.lng };
    });
    return view(group, user);
  });
  app.post('/api/groups/:code/unlock', async (req) => {
    const user = await current(req);
    const { group } = await mutate(String(req.params.code).toUpperCase(), (g) => {
      needHost(g, user);
      if (g.status !== 'LOCKED') throw fail(409, 'Nothing to unlock.');
      if (Object.keys(g.paid).length) throw fail(409, 'Someone has already paid. Cancel the group to refund everyone.');
      g.status = 'OPEN';
    });
    return view(group, user);
  });
  app.post('/api/groups/:code/cancel', async (req) => {
    const user = await current(req);
    const { group } = await mutate(String(req.params.code).toUpperCase(), (g) => {
      needHost(g, user);
      if (g.status === 'PLACED') throw fail(409, 'The order is placed. Cancel it from your orders.');
      g.status = 'CANCELLED';
    });
    return view(group, user);
  });
  app.post('/api/groups/:code/pay', async (req) => {
    const user = await current(req);
    const { group, result } = await mutate(String(req.params.code).toUpperCase(), (g) => {
      needMember(g, user);
      if (g.status !== 'LOCKED') throw fail(409, 'Payment opens once the host locks the order.');
      const mine = sum(g.lines.filter((l) => l.userId === user.id));
      if (!mine) throw fail(409, 'You have nothing in this order.');
      if (g.paid[user.id]) return { done: false };
      g.paid[user.id] = { amountMinor: mine, method: req.body?.payment === 'cod' ? 'cod' : 'mock', at: new Date().toISOString() };
      const owing = g.members.filter((m) => sum(g.lines.filter((l) => l.userId === m.id)) > 0 && !g.paid[m.id]);
      return { done: owing.length === 0, snapshot: structuredClone(g) };
    });
    if (result.done) {
      const g = result.snapshot;
      const shares = g.members.map((m) => ({ userId: m.id, name: m.name, amountMinor: sum(g.lines.filter((l) => l.userId === m.id)) })).filter((x) => x.amountMinor > 0);
      try {
        const body = { restaurantId: g.restaurantId, items: g.lines.map(({ itemId, qty, modifiers }) => ({ itemId, qty, modifiers })), address: g.address, payment: shares.every((x) => g.paid[x.userId]?.method === 'cod') ? 'cod' : 'mock' };
        const placed = await placeOrder({ id: g.hostId, name: g.hostName }, body, `group-order-${g.code}-${g.round}`, { group: { code: g.code, shares } });
        const { group: after } = await mutate(g.code, (x) => { x.status = 'PLACED'; x.orderId = placed.orderId; });
        return view(after, user);
      } catch (err) {
        await mutate(g.code, (x) => { delete x.paid[user.id]; });
        throw err;
      }
    }
    return view(group, user);
  });
  app.get('/api/queues', async () => kitchen.all());
}
