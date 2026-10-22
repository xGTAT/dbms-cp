import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { priceLine } from '../../menu/src/pricing.js';
const scrypt = promisify(scryptCb);
const digest = s => createHash('sha256').update(s).digest('hex');
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, address: u.address || null });
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const finitePoint = p => p && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p.lng) && Math.abs(p.lng) <= 180;
const transitions = { CONFIRMED: 'PREPARING', PREPARING: 'READY', READY: 'OUT_FOR_DELIVERY', OUT_FOR_DELIVERY: 'DELIVERED' };

export function registerPlatform(app, { store, repo, saga, env = process.env, log = null }) {
  const production = env.NODE_ENV === 'production';
  const restaurantId = env.RESTAURANT_ID || 'rest_42';
  const pickup = { lat: Number(env.PICKUP_LAT || 18.4636), lng: Number(env.PICKUP_LNG || 73.8681) };
  const buckets = new Map();
  const internalHeaders = { 'Content-Type': 'application/json', 'x-service-token': env.SERVICE_TOKEN || '' };
  const cookieOptions = `Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${production ? '; Secure' : ''}`;
  if (production && (!env.SERVICE_TOKEN || env.SERVICE_TOKEN.length < 32 || !env.OPERATOR_TOKEN || env.OPERATOR_TOKEN.length < 32 || !env.PUBLIC_ORIGIN?.startsWith('https://'))) throw new Error('Production requires HTTPS PUBLIC_ORIGIN and distinct strong SERVICE_TOKEN / OPERATOR_TOKEN');
  if (production && env.SERVICE_TOKEN === env.OPERATOR_TOKEN) throw new Error('Operator and service tokens must differ');

  async function upstream(service, path, body) {
    let res;
    try { res = await fetch(`${env[`${service.toUpperCase()}_URL`] || `http://localhost:${{ menu:3001, payment:3002, dispatch:3003 }[service]}`}${path}`, { method: body ? 'POST' : 'GET', headers: internalHeaders, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(7000) }); }
    catch { throw fail(503, 'A service is temporarily unavailable. Please try again.'); }
    const data = await res.json();
    if (!res.ok) throw fail(res.status, data.message || 'This action could not be completed.');
    return data;
  }
  async function current(req) {
    const token = req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('session='))?.slice(8);
    if (!token) throw fail(401, 'Please sign in to continue.');
    const session = await store.get('session', digest(token));
    if (!session || session.expires < Date.now()) throw fail(401, 'Your session expired. Please sign in again.');
    const user = await store.get('user', session.email);
    if (!user) throw fail(401, 'Please sign in again.');
    return user;
  }
  function operator(req) {
    const given = req.headers.authorization?.replace(/^Bearer /,'') || '';
    if (!env.OPERATOR_TOKEN || Buffer.byteLength(given) !== Buffer.byteLength(env.OPERATOR_TOKEN) || !timingSafeEqual(Buffer.from(given), Buffer.from(env.OPERATOR_TOKEN))) throw fail(401, 'Operator sign-in required.');
  }
  async function session(reply,user) {
    const token = randomBytes(32).toString('hex');
    await store.put('session',digest(token),{ email:user.email, expires:Date.now()+604800000 });
    reply.header('Set-Cookie',`session=${token}; ${cookieOptions}`);
    return { user:publicUser(user) };
  }
  async function owned(req,id) {
    const user = await current(req), checkout = await store.get('checkout',id);
    if (!checkout || checkout.customerId !== user.id) throw fail(404,'Order not found.');
    return checkout;
  }
  async function paymentView(checkout,order) {
    if (checkout.payment==='cod' || !checkout.payment) return { method:'cod', label:'Cash on delivery', status: order.status==='CONFIRMED'?'DUE':'NONE', ledger:[] };
    try { const p=await upstream('payment',`/payments/${checkout.orderId}`); return { method:'mock', label:'Demo payment', status:p.status, amountMinor:Number(p.amount_minor), ledger:(p.ledger||[]).map(l=>({kind:l.kind,amountMinor:Number(l.amount_minor),at:l.created_at})) }; }
    catch { return { method:'mock', label:'Demo payment', status: order.status==='CANCELLED'?'NOT_CHARGED':'PENDING', ledger:[] }; }
  }
  async function present(checkout) {
    const order = await repo.getOrder(checkout.orderId);
    const fulfillment = await store.get('fulfillment',checkout.orderId);
    let driver = null;
    if (order.status === 'CONFIRMED' && fulfillment?.stage !== 'DELIVERED') {
      try {
        const assignment = await upstream('dispatch',`/assignments/${checkout.orderId}`);
        const { drivers } = await upstream('dispatch','/drivers');
        const d = drivers.find(d=>d.driver_id===assignment.driver_id);
        if (d) { const location = await store.get('location',checkout.orderId); driver = { name:d.name, ...(location && Date.now()-location.at<120000 ? {lat:location.lat,lng:location.lng,locationAt:location.at} : {}) }; }
      } catch { /* map remains unavailable, never substitute a position */ }
    }
    return { ...checkout, status:order.status, stage:order.status==='CONFIRMED' ? (fulfillment?.stage || 'CONFIRMED') : order.status, failureReason:order.failure_reason, driver, events:fulfillment?.events || [], payment:await paymentView(checkout,order) };
  }
  app.addHook('onRequest',async (req,reply)=>{
    reply.header('Content-Security-Policy', "default-src 'self'; script-src 'self' https://maps.googleapis.com https://maps.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.googleusercontent.com; connect-src 'self' https://*.googleapis.com https://*.gstatic.com https://*.google.com; frame-src https://www.google.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'");
    reply.header('X-Content-Type-Options' ,'nosniff').header('Referrer-Policy','strict-origin-when-cross-origin').header('X-Frame-Options','DENY');
    if (req.url.startsWith('/api/')) {
      reply.header('Cache-Control','no-store');
      if (!['GET','HEAD'].includes(req.method)) {
        const origin=req.headers.origin;
        if (origin && origin !== (env.PUBLIC_ORIGIN || `${req.protocol}://${req.headers.host}`)) throw fail(403,'Cross-site request refused.');
        if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415,'JSON required.');
      }
      const key=`${req.ip}:${req.url.startsWith('/api/auth')?'auth':'api'}`;
      const now=Date.now(), old=buckets.get(key);const b=old && old.until>now ? old : { count:0,until:now+60000 };b.count++;buckets.set(key,b);
      if (b.count > (req.url.startsWith('/api/auth')?20:180)) { reply.header('Retry-After','60'); throw fail(429,'Too many requests. Try again shortly.'); }
      if (buckets.size>10000) for(const[k,v]of buckets)if(v.until<now)buckets.delete(k);
    }
  });
  app.get('/ready',async (_req,reply)=>{
    try { await store.get('readiness','probe');await Promise.all(['menu','dispatch','payment'].map(s=>upstream(s,'/health')));return {ok:true}; }
    catch { return reply.status(503).send({ok:false}); }
  });
  app.get('/api/config',async()=>({ name:env.KITCHEN_NAME || 'Gather Kitchen', restaurantId, pickup, mapsKey:env.GOOGLE_MAPS_API_KEY || '', currency:'INR', paymentMode:'mock', paymentModes:['mock','cod'] }));
  app.get('/api/menu',async()=>upstream('menu',`/menus/${restaurantId}`));
  app.post('/api/auth/register',async(req,reply)=>{
    const { name,email:raw,password }=req.body||{},email=String(raw||'').trim().toLowerCase();
    if(typeof name!=='string'||name.trim().length<2||name.length>80||!/^\S+@\S+\.\S+$/.test(email)||email.length>200||typeof password!=='string'||password.length<10||password.length>128)throw fail(400,'Use your name, a valid email and a password of 10-128 characters.');
    const salt=randomBytes(16).toString('hex'),hash=(await scrypt(password,salt,64)).toString('hex');
    const user={id:randomUUID(),name:name.trim(),email,salt,hash,createdAt:new Date().toISOString()};
    if(!await store.insert('user',email,user))throw fail(409,'Unable to create this account. Try signing in.');
    return session(reply,user);
  });
  app.post('/api/auth/login',async(req,reply)=>{
    const email=String(req.body?.email||'').trim().toLowerCase(),password=req.body?.password;
    if(typeof password!=='string'||password.length>128)throw fail(401,'Email or password is incorrect.');
    const user=await store.get('user',email),hash=await scrypt(password,user?.salt||'invalid-account-salt',64);
    if(!user||!timingSafeEqual(hash,Buffer.from(user.hash,'hex')))throw fail(401,'Email or password is incorrect.');
    return session(reply,user);
  });
  app.post('/api/auth/logout',async(req,reply)=>{
    const token=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('session='))?.slice(8);
    if(token)await store.remove('session',digest(token));
    reply.header('Set-Cookie',`session=; ${cookieOptions}; Max-Age=0`);return{ok:true};
  });
  app.get('/api/me',async req=>({user:publicUser(await current(req))}));
  app.put('/api/me/address',async req=>{
    const user=await current(req),a=req.body;
    if(typeof a?.line!=='string'||a.line.trim().length<8||a.line.length>300||!/^\+?[\d ()-]{8,20}$/.test(a.phone||'')||!finitePoint(a))throw fail(400,'Enter a complete address, phone number and valid map coordinates.');
    user.address={line:a.line.trim(),phone:a.phone,lat:a.lat,lng:a.lng,note:String(a.note||'').slice(0,200)};await store.put('user',user.email,user);return{user:publicUser(user)};
  });
  app.post('/api/orders',async(req,reply)=>{
    const user=await current(req),{items,address}=req.body||{},payment=(req.body||{}).payment==='cod'?'cod':'mock',key=req.headers['idempotency-key'];
    if(typeof key!=='string'||!/^[\w-]{16,80}$/.test(key))throw fail(400,'A checkout key is required.');
    if(!Array.isArray(items)||items.length<1||items.length>30||items.some(i=>!Number.isInteger(i.qty)||i.qty<1||i.qty>20||!Array.isArray(i.modifiers)||i.modifiers.length>12))throw fail(400,'Check your item quantities.');
    if(!address||typeof address.line!=='string'||address.line.length<8||address.line.length>300||!/^\+?[\d ()-]{8,20}$/.test(address.phone||'')||!finitePoint(address))throw fail(400,'Complete your delivery address and map coordinates.');
    const fingerprint=digest(JSON.stringify({items,address,payment})),keyId=`${user.id}:${key}`,old=await store.get('key',keyId);
    if(old){if(old.fingerprint!==fingerprint)throw fail(409,'This checkout key was already used for different items.');const c=await store.get('checkout',old.orderId);if(!c)throw fail(409,'Checkout is being prepared. Retry with the same key.');return reply.status(202).send({orderId:c.orderId});}
    if (Math.hypot(address.lat-pickup.lat, (address.lng-pickup.lng)*Math.cos(pickup.lat*Math.PI/180))*111000 > Number(env.DELIVERY_RADIUS_M || 10000)) throw fail(400,'This address is outside our delivery area.');
    const {items:menu}=await upstream('menu',`/menus/${restaurantId}`);
    let totalMinor=0;
    const lines=items.map(line=>{const item=menu.find(i=>i._id===line.itemId);let priced;try{priced=priceLine(item,line);}catch(err){throw fail(err.status || 400,err.message);}totalMinor+=priced.unitMinor*line.qty;return{...line,name:item.name,unitMinor:priced.unitMinor};});
    const orderId=randomUUID(),checkout={orderId,customerId:user.id,customerName:user.name,items:lines,address:{line:address.line.trim(),phone:address.phone,note:String(address.note||'').slice(0,200),lat:address.lat,lng:address.lng},totalMinor,payment,createdAt:new Date().toISOString()};
    const order={orderId,customerId:user.id,restaurantId,items,cardToken:payment==='cod'?'cod':'tok_mock_ok',pickup,dropoff:address};
    if(repo.createCheckout) {
      if(!await repo.createCheckout({keyId,fingerprint,checkout,order}))throw fail(409,'Checkout already in progress. Retry with the same key.');
    } else {
      if(!await store.insert('key',keyId,{orderId,fingerprint}))throw fail(409,'Checkout already in progress. Retry with the same key.');
      try {await store.put('checkout',orderId,checkout);await repo.createOrder(order);await repo.createSaga(orderId);}
      catch(e){await store.remove('checkout',orderId);await store.remove('key',keyId);throw e;}
    }
    saga.execute({orderId,customerId:user.id,restaurantId,items,cardToken:payment==='cod'?'cod':'tok_mock_ok',paymentMethod:payment,pickup,dropoff:address}).catch(e=>log?.error('saga.crashed',{orderId,err:e}));
    return reply.status(202).send({orderId});
  });
  app.get('/api/orders',async req=>{const u=await current(req);const cs=(store.customerOrders?await store.customerOrders(u.id):(await store.list('checkout')).filter(c=>c.customerId===u.id)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,100);return{orders:await Promise.all(cs.map(present))};});
  app.get('/api/orders/:id',async req=>present(await owned(req,req.params.id)));
  app.get('/api/operator/orders',async req=>{operator(req);const cs=(store.recentOrders?await store.recentOrders():await store.list('checkout')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,200);return{orders:await Promise.all(cs.map(present))};});
  app.post('/api/operator/orders/:id/advance',async req=>{
    operator(req);const id=req.params.id,checkout=await store.get('checkout',id);if(!checkout)throw fail(404,'Order not found.');
    const order=await repo.getOrder(id);if(order.status!=='CONFIRMED')throw fail(409,'Only confirmed orders can be fulfilled.');const checkout0=await store.get('checkout',id)||{};
    const old=await store.get('fulfillment',id),stage=old?.stage||'CONFIRMED',next=transitions[stage];
    if(req.body?.stage!==next||!next)throw fail(409,'Order changed. Refresh before continuing.');
    // Side effects are idempotent. A crash before compare-and-set can be retried.
    if(next==='PREPARING')await upstream('menu','/commands/consume',{orderId:id});
    if(next==='DELIVERED'){
      if(checkout0.payment==='cod'&&req.body.cashCollected!==true)throw fail(400,'Confirm cash was collected before completing delivery.');
      await upstream('dispatch','/commands/release',{orderId:id});
    }
    const value={stage:next,events:[...(old?.events||[]),{stage:next,at:new Date().toISOString()}],cashCollected:next==='DELIVERED'&&checkout0.payment==='cod'};
    const saved=old?await store.cas('fulfillment',id,old,value):await store.insert('fulfillment',id,value);
    if(!saved)throw fail(409,'Order changed. Refresh before continuing.');return present(checkout);
  });
  app.post('/api/operator/orders/:id/location',async req=>{
    operator(req);const checkout=await store.get('checkout',req.params.id);if(!checkout)throw fail(404,'Order not found.');
    const f=await store.get('fulfillment',req.params.id);if(f?.stage!=='OUT_FOR_DELIVERY')throw fail(409,'Start delivery before sharing location.');
    if(!finitePoint(req.body))throw fail(400,'Valid location required.');
    const a=await upstream('dispatch',`/assignments/${req.params.id}`);await upstream('dispatch','/location',{driverId:a.driver_id,orderId:req.params.id,lat:req.body.lat,lng:req.body.lng});await store.put('location',req.params.id,{lat:req.body.lat,lng:req.body.lng,at:Date.now()});return {ok:true};
  });
}
