import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
// Maps, delivery estimates, favourites, delivery preferences and reviews.
// The TomTom key stays on the server: the browser only calls these routes.
export const DELIVERY_PREFS = ['leave_door', 'no_bell', 'leave_guard', 'call_arrival', 'no_call', 'hand_over', 'no_cutlery'];

// Food preparation time by kind of kitchen, in minutes.
const PREP_BY_TYPE = [
  [/bakery|sweet|mithai|mastani|dessert|cake/, 10],
  [/cafe|irani|parsi|coffee|snack|sandwich/, 15],
  [/misal|street|chaat|vada|pav/, 15],
  [/thali|maharashtrian|south|dosa|pure veg/, 20],
  [/pizza|burger|fast|chinese|asian|thai|north indian|continental/, 25],
  [/seafood|coastal|biryani|grill|barbecue|kebab|non-veg/, 30],
];
export function prepMinutesFor(rest) {
  if (rest.kind === 'business' && Number.isInteger(rest.prepMinutes)) return rest.prepMinutes;
  const text = (rest.cuisine || []).join(' ').toLowerCase();
  const hit = PREP_BY_TYPE.find(([re]) => re.test(text));
  return hit ? hit[1] : (rest.prepMinutes || 25);
}
const toRad = (d) => d * Math.PI / 180;
export function crowFlies(a, b) {
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(x));
}
// Used only when TomTom cannot answer. Road distance is about 1.35x the straight line; bikes average 20 km/h in the city.
const guess = (a, b) => { const d = Math.round(crowFlies(a, b) * 1.35); return { distanceM: d, driveMin: Math.max(2, Math.round(d / 1000 / 20 * 60)), delayMin: 0, source: 'estimate' }; };

export function registerExtras(app, { store, current, upstream, fail, finitePoint, env = process.env, kitchen, present, log = null }) {
  const fromFile = () => { try { return readFileSync(env.TOMTOM_API_KEY_FILE || '/app/.tomtom', 'utf8').trim(); } catch { return ''; } };
  const key = env.TOMTOM_API_KEY || fromFile();
  const cache = new Map();
  const memo = async (k, ttl, fn) => {
    const hit = cache.get(k);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = await fn();
    cache.set(k, { until: Date.now() + ttl, value });
    if (cache.size > 800) for (const [kk, v] of cache) if (v.until < Date.now()) cache.delete(kk);
    return value;
  };
  const tomtom = async (path, params = {}, init = {}) => {
    const res = await fetch(`https://api.tomtom.com${path}?${new URLSearchParams({ ...params, key })}`, { ...init, signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`tomtom ${res.status}`);
    return res;
  };
  const point = (q) => ({ lat: Number(q.lat), lng: Number(q.lng) });
  const needPoint = (q) => { const p = point(q); if (!finitePoint(p) || q.lat === '' || q.lng === '') throw fail(400, 'A valid location is required.'); return p; };
  const r5 = (n) => Math.round(n * 1000) / 1000;

  async function route(from, to) {
    if (!key) return guess(from, to);
    try {
      return await memo(`r:${r5(from.lat)},${r5(from.lng)}:${r5(to.lat)},${r5(to.lng)}`, 120000, async () => {
        const res = await tomtom(`/routing/1/calculateRoute/${from.lat},${from.lng}:${to.lat},${to.lng}/json`, { traffic: 'true', travelMode: 'motorcycle', routeType: 'fastest' });
        const s = (await res.json()).routes[0].summary;
        return { distanceM: s.lengthInMeters, driveMin: Math.max(1, Math.round(s.travelTimeInSeconds / 60)), delayMin: Math.round((s.trafficDelayInSeconds || 0) / 60), source: 'tomtom' };
      });
    } catch (err) { log?.warn?.('eta.route_failed', { err: String(err) }); return guess(from, to); }
  }
  // One request for many kitchens.
  async function matrix(from, rests) {
    if (!key || !rests.length) return rests.map((r) => guess(from, r));
    try {
      return await memo(`m:${r5(from.lat)},${r5(from.lng)}:${rests.length}`, 180000, async () => {
        const res = await tomtom('/routing/matrix/2', {}, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ origins: [{ point: { latitude: from.lat, longitude: from.lng } }], destinations: rests.map((r) => ({ point: { latitude: r.lat, longitude: r.lng } })), options: { departAt: 'now', routeType: 'fastest', traffic: 'live' } }),
        });
        const out = rests.map((r) => guess(from, r));
        for (const c of (await res.json()).data || []) {
          const s = c.routeSummary; if (!s) continue;
          out[c.destinationIndex] = { distanceM: s.lengthInMeters, driveMin: Math.max(1, Math.round(s.travelTimeInSeconds / 60)), delayMin: Math.round((s.trafficDelayInSeconds || 0) / 60), source: 'tomtom' };
        }
        return out;
      });
    } catch (err) { log?.warn?.('eta.matrix_failed', { err: err?.message }); return rests.map((r) => guess(from, r)); }
  }
  const queueOf = async (id) => { try { return (await kitchen.all()).queues?.[id] || null; } catch { return null; } };
  const compose = (rest, leg, q) => {
    const prep = prepMinutesFor(rest), wait = q ? Math.max(0, (q.etaMin || 0) - (q.prepMin || prep)) : 0;
    const prepTotal = prep + wait, total = prepTotal + 3 + leg.driveMin;
    return { prepMin: prepTotal, driveMin: leg.driveMin, delayMin: leg.delayMin, distanceM: leg.distanceM, totalMin: total, source: leg.source };
  };
  const origin = (rest, rid) => ({ lat: rest.lat, lng: rest.lng, rid });

  // Estimate for one kitchen and one address (used at checkout and when an order is placed).
  async function etaFor(rest, from, to) {
    const leg = await route(from, to);
    return { ...compose(rest, leg, await queueOf(rest._id)), at: new Date().toISOString() };
  }

  app.get('/api/eta', async (req) => {
    const to = needPoint(req.query), { restaurant: rest } = await upstream('menu', `/restaurants/${encodeURIComponent(String(req.query.restaurantId || ''))}`);
    return etaFor(rest, origin(rest), to);
  });
  app.get('/api/eta/batch', async (req) => {
    const to = needPoint(req.query);
    const { restaurants } = await upstream('menu', '/restaurants');
    const live = restaurants.filter((r) => r.status !== 'hidden' && Number.isFinite(r.lat) && Number.isFinite(r.lng));
    const legs = await matrix(to, live.slice(0, 90));
    const queues = (await kitchen.all().catch(() => ({ queues: {} }))).queues || {};
    const etas = {};
    live.slice(0, 90).forEach((r, n) => { etas[r._id] = compose(r, legs[n], queues[r._id]); });
    return { etas, source: key ? 'tomtom' : 'estimate' };
  });

  app.get('/api/geo/reverse', async (req) => {
    const p = needPoint(req.query);
    if (!key) return { line: '', area: '', city: '', source: 'none' };
    return memo(`g:${p.lat.toFixed(5)},${p.lng.toFixed(5)}`, 600000, async () => {
      try {
        const a = (await (await tomtom(`/search/2/reverseGeocode/${p.lat},${p.lng}.json`, { radius: '80' })).json()).addresses?.[0]?.address;
        if (!a) return { line: '', area: '', city: '', source: 'none' };
        const line = [a.streetNameAndNumber || a.street, a.municipalitySubdivision, a.municipality, a.postalCode].filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).join(', ');
        return { line: line.slice(0, 300), area: a.municipalitySubdivision || a.municipality || '', city: a.municipality || '', postal: a.postalCode || '', source: 'tomtom' };
      } catch { return { line: '', area: '', city: '', source: 'none' }; }
    });
  });
  // Static map picture with the key kept server-side. The pin is drawn by the page.
  app.get('/api/geo/map', async (req, reply) => {
    const p = needPoint(req.query), zoom = Math.min(18, Math.max(5, Math.round(Number(req.query.zoom) || 16)));
    const w = Math.min(1024, Math.max(200, Math.round(Number(req.query.w) || 640))), hgt = Math.min(1024, Math.max(120, Math.round(Number(req.query.h) || 320)));
    if (!key) return reply.status(404).send({ message: 'Map is not available.' });
    try {
      const buf = await memo(`i:${p.lat.toFixed(5)},${p.lng.toFixed(5)},${zoom},${w},${hgt}`, 900000, async () => Buffer.from(await (await tomtom('/map/1/staticimage', { zoom: String(zoom), center: `${p.lng},${p.lat}`, format: 'png', layer: 'basic', style: 'main', width: String(w), height: String(hgt) })).arrayBuffer()));
      return reply.header('Content-Type', 'image/png').header('Cache-Control', 'private, max-age=600').send(buf);
    } catch { return reply.status(502).send({ message: 'Map is not available right now.' }); }
  });

  // Road path between two points for the tracking map. TomTom when a key is set,
  // a straight line otherwise (the page labels which it got).
  // Road path between two points, shared by the tracking route API and the order autopilot.
  async function routeLine(from, to) {
    const straight = { line: { type: 'LineString', coordinates: [[from.lng, from.lat], [to.lng, to.lat]] }, driveMin: guess(from, to).driveMin, source: 'estimate' };
    if (!key) return straight;
    return memo(`rt:${r5(from.lat)},${r5(from.lng)}:${r5(to.lat)},${r5(to.lng)}`, 300000, async () => {
      try {
        const data = await (await tomtom(`/routing/1/calculateRoute/${from.lat},${from.lng}:${to.lat},${to.lng}/json`, { traffic: 'true', travelMode: 'motorcycle', routeType: 'fastest' })).json();
        const r0 = data.routes[0];
        const pts = r0.legs.flatMap((l) => l.points.map((p) => [p.longitude, p.latitude]));
        return { line: { type: 'LineString', coordinates: pts }, driveMin: Math.max(1, Math.round(r0.summary.travelTimeInSeconds / 60)), source: 'tomtom' };
      } catch { return straight; }
    });
  }
  app.get('/api/geo/route', async (req) => {
    const from = { lat: Number(req.query.fromLat), lng: Number(req.query.fromLng) }, to = { lat: Number(req.query.toLat), lng: Number(req.query.toLng) };
    if (!finitePoint(from) || !finitePoint(to)) throw fail(400, 'Valid locations are required.');
    return routeLine(from, to);
  });

  // ---- favourites and delivery preferences ----
  const own = async (req) => current(req);
  app.put('/api/me/favorites/:id', async (req) => {
    const user = await own(req), id = String(req.params.id);
    await upstream('menu', `/restaurants/${encodeURIComponent(id)}`);
    user.favorites = [...new Set([...(user.favorites || []), id])].slice(-200);
    await store.put('user', user.email, user);
    return { favorites: user.favorites };
  });
  app.delete('/api/me/favorites/:id', async (req) => {
    const user = await own(req);
    user.favorites = (user.favorites || []).filter((f) => f !== req.params.id);
    await store.put('user', user.email, user);
    return { favorites: user.favorites };
  });
  app.put('/api/me/prefs', async (req) => {
    const user = await own(req), b = req.body || {};
    const delivery = [].concat(b.delivery || []).filter((d) => DELIVERY_PREFS.includes(d));
    if (delivery.includes('call_arrival') && delivery.includes('no_call')) throw fail(400, 'Pick either "Call when you arrive" or "Do not call".');
    user.prefs = { delivery: [...new Set(delivery)], note: String(b.note || '').slice(0, 200), payment: ['mock', 'cod'].includes(b.payment) ? b.payment : (user.prefs?.payment || 'mock') };
    await store.put('user', user.email, user);
    return { prefs: user.prefs };
  });

  // ---- saved addresses ----
  const ADDRESS_LABELS = ['Home', 'Work', 'Other'];
  const cleanAddr = (a) => ({ id: a.id, label: a.label, line: a.line, phone: a.phone, lat: a.lat, lng: a.lng, note: a.note || '' });
  const readAddrBody = (b) => {
    if (typeof b?.line !== 'string' || b.line.trim().length < 8 || b.line.length > 300) throw fail(400, 'Enter a complete address.');
    if (!/^\+?[\d ()-]{8,20}$/.test(b.phone || '')) throw fail(400, 'Enter a valid phone number.');
    if (!b || !Number.isFinite(b.lat) || Math.abs(b.lat) > 90 || !Number.isFinite(b.lng) || Math.abs(b.lng) > 180) throw fail(400, 'Set the map pin for this address.');
    const label = ADDRESS_LABELS.includes(b.label) ? b.label : 'Other';
    return { label, line: b.line.trim(), phone: b.phone, lat: b.lat, lng: b.lng, note: String(b.note || '').slice(0, 200) };
  };
  app.post('/api/me/addresses', async (req) => {
    const user = await own(req), a = readAddrBody(req.body || {});
    user.addresses = user.addresses || [];
    if (user.addresses.length >= 10) throw fail(400, 'You can save up to 10 addresses.');
    const addr = { id: randomUUID(), ...a };
    user.addresses.push(addr);
    if (!user.address) user.address = { line: addr.line, phone: addr.phone, lat: addr.lat, lng: addr.lng, note: addr.note };
    await store.put('user', user.email, user);
    return { address: cleanAddr(addr), addresses: user.addresses.map(cleanAddr) };
  });
  app.put('/api/me/addresses/:id', async (req) => {
    const user = await own(req), a = readAddrBody(req.body || {});
    const list = user.addresses || [], i = list.findIndex((x) => x.id === req.params.id);
    if (i < 0) throw fail(404, 'Address not found.');
    list[i] = { ...list[i], ...a };
    user.addresses = list;
    await store.put('user', user.email, user);
    return { address: cleanAddr(list[i]), addresses: list.map(cleanAddr) };
  });
  app.delete('/api/me/addresses/:id', async (req) => {
    const user = await own(req);
    user.addresses = (user.addresses || []).filter((x) => x.id !== req.params.id);
    await store.put('user', user.email, user);
    return { addresses: user.addresses.map(cleanAddr) };
  });

  // ---- reviews ----
  const clean = (r) => ({ orderId: r.orderId, restaurantId: r.restaurantId, rating: r.rating, text: r.text, name: r.name, createdAt: r.createdAt, updatedAt: r.updatedAt });
  const firstName = (n) => { const [a, b] = String(n || 'Guest').trim().split(/\s+/); return b ? `${a} ${b[0]}.` : a; };
  app.post('/api/orders/:id/review', async (req) => {
    const user = await own(req), checkout = await store.get('checkout', req.params.id);
    if (!checkout || checkout.customerId !== user.id) throw fail(404, 'Order not found.');
    const o = await present(checkout);
    if (o.stage !== 'DELIVERED') throw fail(409, 'You can review an order after it is delivered.');
    const b = req.body || {}, rating = Number(b.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw fail(400, 'Choose a rating from 1 to 5 stars.');
    const text = String(b.text || '').trim().slice(0, 600), old = await store.get('review', checkout.orderId), now = new Date().toISOString();
    const review = { orderId: checkout.orderId, restaurantId: checkout.restaurantId, userId: user.id, name: firstName(user.name), rating, text, createdAt: old?.createdAt || now, updatedAt: now };
    await store.put('review', checkout.orderId, review);
    return { review: clean(review) };
  });
  app.delete('/api/orders/:id/review', async (req) => {
    const user = await own(req), checkout = await store.get('checkout', req.params.id);
    if (!checkout || checkout.customerId !== user.id) throw fail(404, 'Order not found.');
    const old = await store.get('review', checkout.orderId);
    if (!old) throw fail(404, 'No review to delete.');
    await store.remove('review', checkout.orderId);
    return { ok: true };
  });
  app.get('/api/me/reviews', async (req) => {
    const user = await own(req), out = {};
    for (const r of await store.list('review')) if (r.userId === user.id) out[r.orderId] = clean(r);
    return { reviews: out };
  });
  const summary = (list) => ({ count: list.length, avg: list.length ? Math.round(list.reduce((n, r) => n + r.rating, 0) / list.length * 10) / 10 : 0, reviews: list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 30).map(clean) });
  app.get('/api/restaurants/:id/reviews', async (req) => summary((await store.list('review')).filter((r) => r.restaurantId === req.params.id)));
  app.get('/api/business/reviews', async (req) => {
    const user = await own(req);
    if (user.role !== 'business' || !user.restaurantId) throw fail(403, 'This area is for restaurant accounts.');
    return summary((await store.list('review')).filter((r) => r.restaurantId === user.restaurantId));
  });
  return { etaFor, routeLine };
}
