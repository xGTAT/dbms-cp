import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { priceLine } from '../../menu/src/pricing.js';
import { createKitchenQueue, registerGroups } from './groups.js';
import { registerExtras, crowFlies } from './extras.js';
const scrypt = promisify(scryptCb);
const digest = s => createHash('sha256').update(s).digest('hex');
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, address: u.address || null, addresses: u.addresses || [], role: u.role || 'customer', restaurantId: u.restaurantId || null, favorites: u.favorites || [], prefs: u.prefs || { delivery: [], note: '' } });
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const finitePoint = p => p && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p.lng) && Math.abs(p.lng) <= 180;
// Restaurant food delivered in India carries 5% GST on the food subtotal.
const GST_RATE = 0.05;
const gstOf = n => Math.round(n * GST_RATE);
const transitions = { CONFIRMED: 'PREPARING', PREPARING: 'READY', READY: 'OUT_FOR_DELIVERY', OUT_FOR_DELIVERY: 'DELIVERED' };

export function registerPlatform(app, { store, repo, saga, env = process.env, log = null }) {
  const production = env.NODE_ENV === 'production';
  const restaurantId = env.RESTAURANT_ID || 'rest_42';
  const pickup = { lat: Number(env.PICKUP_LAT || 18.4636), lng: Number(env.PICKUP_LNG || 73.8681) };
  const buckets = new Map();
  let extras = null;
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
  async function operator(req, roles = null) {
    const given = req.headers.authorization?.replace(/^Bearer /,'') || '';
    let ctx = null;
    if (env.OPERATOR_TOKEN && Buffer.byteLength(given) === Buffer.byteLength(env.OPERATOR_TOKEN) && timingSafeEqual(Buffer.from(given), Buffer.from(env.OPERATOR_TOKEN))) ctx = { name: 'workspace-key', role: 'admin' };
    else if (given) {
      const s = await store.get('opsession', digest(given));
      if (s && s.expires > Date.now()) ctx = { name: s.name, role: s.role };
    }
    if (!ctx) throw fail(401, 'Operator sign-in required.');
    if (roles && !roles.includes(ctx.role)) throw fail(403, 'Your role cannot perform this action.');
    return ctx;
  }
  async function session(reply,user) {
    const token = randomBytes(32).toString('hex');
    await store.put('session',digest(token),{ sid:digest(token), email:user.email, expires:Date.now()+604800000 });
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
    try { const p=await upstream('payment',`/payments/${checkout.orderId}`); return { method:'mock', label:'Paid online', status:p.status, amountMinor:Number(p.amount_minor), ledger:(p.ledger||[]).map(l=>({kind:l.kind,amountMinor:Number(l.amount_minor),at:l.created_at})) }; }
    catch { return { method:'mock', label:'Paid online', status: order.status==='CANCELLED'?'NOT_CHARGED':'PENDING', ledger:[] }; }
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
    return { ...checkout, status:order.status, stage:order.status==='CONFIRMED' ? (fulfillment?.stage || 'CONFIRMED') : order.status, failureReason:order.failure_reason, pickup:order.pickup||null, driver, events:fulfillment?.events || [], payment:await paymentView(checkout,order) };
  }
  app.addHook('onRequest',async (req,reply)=>{
    reply.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https://tiles.openfreemap.org; connect-src 'self' https://tiles.openfreemap.org; worker-src 'self' blob:; child-src blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'");
    reply.header('X-Content-Type-Options' ,'nosniff').header('Referrer-Policy','strict-origin-when-cross-origin').header('X-Frame-Options','DENY');
    if (req.url.startsWith('/api/')) {
      reply.header('Cache-Control','no-store');
      if (!['GET','HEAD'].includes(req.method)) {
        const origin=req.headers.origin;
        if (origin) {
          const want=env.PUBLIC_ORIGIN || `${req.protocol}://${req.headers.host}`;
          const loop=(u)=>{ try { const x=new URL(u); return ['localhost','127.0.0.1','[::1]'].includes(x.hostname) ? x.port : null; } catch { return null; } };
          const sameMachine=loop(origin)!==null && loop(origin)===loop(`${req.protocol}://${req.headers.host}`);
          if (origin !== want && !sameMachine) throw fail(403,'Cross-site request refused.');
        }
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
  app.get('/api/restaurants',async()=>upstream('menu','/restaurants'));
  app.get('/api/restaurants/:id',async req=>upstream('menu',`/restaurants/${encodeURIComponent(req.params.id)}`));
  const slug=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,30)||'kitchen';
  async function owner(req){
    const user=await current(req);
    if(user.role!=='business'||!user.restaurantId)throw fail(403,'This area is for restaurant accounts.');
    return user;
  }
  const restaurantFields=b=>({name:b.name,cuisine:b.cuisine,area:b.area,address:b.address,phone:b.phone,description:b.description,veg:b.veg,prepMinutes:b.prepMinutes,lat:b.lat,lng:b.lng,image:b.image,logo:b.logo});
  app.post('/api/business/register',async(req,reply)=>{
    const b=req.body||{},email=String(b.email||'').trim().toLowerCase(),r=b.restaurant||{};
    if(typeof b.name!=='string'||b.name.trim().length<2||b.name.length>80||!/^\S+@\S+\.\S+$/.test(email)||email.length>200||typeof b.password!=='string'||b.password.length<10||b.password.length>128)throw fail(400,'Use your name, a valid email and a password of 10-128 characters.');
    const id=`rest_${slug(r.name)}_${randomBytes(3).toString('hex')}`;
    const salt=randomBytes(16).toString('hex'),hash=(await scrypt(b.password,salt,64)).toString('hex');
    const user={id:randomUUID(),name:b.name.trim(),email,salt,hash,role:'business',restaurantId:id,createdAt:new Date().toISOString()};
    if(await store.get('user',email))throw fail(409,'Unable to create this account. Try signing in.');
    await upstream('menu','/commands/restaurant-put',{...restaurantFields(r),_id:id,kind:'business',owner:email,status:'live'});
    if(!await store.insert('user',email,user))throw fail(409,'Unable to create this account. Try signing in.');
    return session(reply,user);
  });
  app.get('/api/business/restaurant',async req=>{const u=await owner(req);return upstream('menu',`/restaurants/${u.restaurantId}`);});
  app.put('/api/business/restaurant',async req=>{
    const u=await owner(req);
    return upstream('menu','/commands/restaurant-put',{...restaurantFields(req.body||{}),_id:u.restaurantId});
  });
  app.post('/api/business/items',async req=>{
    const u=await owner(req),b=req.body||{};
    return upstream('menu','/commands/item-put',{...b,_id:`item_${slug(b.name||'dish')}_${randomBytes(3).toString('hex')}`,restaurantId:u.restaurantId});
  });
  app.put('/api/business/items/:id',async req=>{
    const u=await owner(req);
    return upstream('menu','/commands/item-put',{...(req.body||{}),_id:req.params.id,restaurantId:u.restaurantId});
  });
  app.delete('/api/business/items/:id',async req=>{
    const u=await owner(req);
    return upstream('menu','/commands/item-remove',{itemId:req.params.id,restaurantId:u.restaurantId});
  });
  app.get('/api/business/orders',async req=>{
    const u=await owner(req);
    const cs=(store.recentOrders?await store.recentOrders():await store.list('checkout')).filter(c=>(c.restaurantId||restaurantId)===u.restaurantId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,100);
    return{orders:await Promise.all(cs.map(present))};
  });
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
  app.get('/api/me',async req=>{
    const user=await current(req);
    if(!Array.isArray(user.addresses)){user.addresses=user.address?[{id:randomUUID(),label:'Home',line:user.address.line,phone:user.address.phone,lat:user.address.lat,lng:user.address.lng,note:user.address.note||''}]:[];await store.put('user',user.email,user);}
    return{user:publicUser(user)};
  });
  app.post('/api/auth/forgot',async req=>{
    const email=String(req.body?.email||'').trim().toLowerCase();
    const user=/^\S+@\S+\.\S+$/.test(email)?await store.get('user',email):null;
    if(user){
      const token=randomBytes(24).toString('hex');
      await store.put('reset',digest(token),{email:user.email,expires:Date.now()+1800000});
      // Local build has no mail service: the token is returned directly so the
      // flow works end to end. Production wires this to an email and returns nothing.
      if(!production)return{ok:true,devResetToken:token};
    }
    return{ok:true};
  });
  app.post('/api/auth/reset',async req=>{
    const token=String(req.body?.token||''),password=req.body?.password;
    if(!/^[a-f0-9]{48}$/.test(token)||typeof password!=='string'||password.length<10||password.length>128)throw fail(400,'Reset link is invalid or the password needs 10-128 characters.');
    const reset=await store.get('reset',digest(token));
    if(!reset||reset.expires<Date.now())throw fail(400,'This reset link has expired. Request a new one.');
    const user=await store.get('user',reset.email);
    if(!user)throw fail(400,'This reset link is no longer valid.');
    const salt=randomBytes(16).toString('hex');
    user.salt=salt;user.hash=(await scrypt(password,salt,64)).toString('hex');
    await store.put('user',user.email,user);
    await store.remove('reset',digest(token));
    for(const s of await store.list('session'))if(s.email===user.email&&s.sid)await store.remove('session',s.sid);
    return{ok:true};
  });
  app.put('/api/me/address',async req=>{
    const user=await current(req),a=req.body;
    if(typeof a?.line!=='string'||a.line.trim().length<8||a.line.length>300||!/^\+?[\d ()-]{8,20}$/.test(a.phone||'')||!finitePoint(a))throw fail(400,'Enter a complete address, phone number and valid map coordinates.');
    user.address={line:a.line.trim(),phone:a.phone,lat:a.lat,lng:a.lng,note:String(a.note||'').slice(0,200)};await store.put('user',user.email,user);return{user:publicUser(user)};
  });
  async function placeOrder(user,body,key,extra={}){
    const {items,address}=body||{},rid=typeof body?.restaurantId==='string'?body.restaurantId:restaurantId,payment=(body||{}).payment==='cod'?'cod':'mock';
    if(typeof key!=='string'||!/^[\w-]{16,80}$/.test(key))throw fail(400,'A checkout key is required.');
    if(!Array.isArray(items)||items.length<1||items.length>30||items.some(i=>!Number.isInteger(i.qty)||i.qty<1||i.qty>20||!Array.isArray(i.modifiers)||i.modifiers.length>12))throw fail(400,'Check your item quantities.');
    if(!address||typeof address.line!=='string'||address.line.length<8||address.line.length>300||!/^\+?[\d ()-]{8,20}$/.test(address.phone||'')||!finitePoint(address))throw fail(400,'Complete your delivery address and map coordinates.');
    const fingerprint=digest(JSON.stringify({items,address,payment,rid})),keyId=`${user.id}:${key}`,old=await store.get('key',keyId);
    if(old){if(old.fingerprint!==fingerprint)throw fail(409,'This checkout key was already used for different items.');const c=await store.get('checkout',old.orderId);if(!c)throw fail(409,'Checkout is being prepared. Retry with the same key.');return {orderId:c.orderId};}
    const {restaurant:rest,items:menu}=await upstream('menu',`/restaurants/${encodeURIComponent(rid)}`);
    if(rest.status==='hidden')throw fail(409,'This restaurant is not taking orders right now.');
    const from=rid===restaurantId?pickup:{lat:rest.lat,lng:rest.lng};
    if (Math.hypot(address.lat-from.lat, (address.lng-from.lng)*Math.cos(from.lat*Math.PI/180))*111000 > Number(env.DELIVERY_RADIUS_M || 10000)) throw fail(400,'This address is outside the delivery area.');
    let subtotalMinor=0;
    const lines=items.map(line=>{const item=menu.find(i=>i._id===line.itemId);let priced;try{priced=priceLine(item,line);}catch(err){throw fail(err.status || 400,err.message);}subtotalMinor+=priced.unitMinor*line.qty;return{...line,name:item.name,unitMinor:priced.unitMinor};});
    const taxMinor=gstOf(subtotalMinor),totalMinor=subtotalMinor+taxMinor;
    let eta=null;try{eta=await extras.etaFor(rest,from,address);}catch{/* the order is still valid without an estimate */}
    const orderId=randomUUID(),checkout={orderId,restaurantId:rid,restaurantName:rest.name,customerId:user.id,customerName:user.name,items:lines,address:{line:address.line.trim(),phone:address.phone,note:String(address.note||'').slice(0,200),lat:address.lat,lng:address.lng},subtotalMinor,taxMinor,totalMinor,payment,createdAt:new Date().toISOString(),prefs:user.prefs||{delivery:[],note:''},eta,...extra};
    const order={orderId,customerId:user.id,restaurantId:rid,items,cardToken:payment==='cod'?'cod':'tok_mock_ok',pickup:from,dropoff:address};
    if(repo.createCheckout) {
      if(!await repo.createCheckout({keyId,fingerprint,checkout,order}))throw fail(409,'Checkout already in progress. Retry with the same key.');
    } else {
      if(!await store.insert('key',keyId,{orderId,fingerprint}))throw fail(409,'Checkout already in progress. Retry with the same key.');
      try {await store.put('checkout',orderId,checkout);await repo.createOrder(order);await repo.createSaga(orderId);}
      catch(e){await store.remove('checkout',orderId);await store.remove('key',keyId);throw e;}
    }
    saga.execute({orderId,customerId:user.id,restaurantId:rid,items,cardToken:payment==='cod'?'cod':'tok_mock_ok',paymentMethod:payment,pickup:from,dropoff:address}).catch(e=>log?.error('saga.crashed',{orderId,err:e}));
    return {orderId};
  }
  app.post('/api/orders',async(req,reply)=>{
    const r=await placeOrder(await current(req),req.body,req.headers['idempotency-key']);
    return reply.status(202).send(r);
  });
  const kitchen=createKitchenQueue({store,repo,upstream});
  registerGroups(app,{store,current,upstream,placeOrder,present,fail,finitePoint,kitchen,restaurantId,pickup,env});
  extras=registerExtras(app,{store,current,upstream,fail,finitePoint,env,kitchen,present,log});

  // Order autopilot: a placed order cooks in well under a minute, goes out for
  // delivery, and the rider then follows the real road route in real time,
  // arriving on the estimate. The sweeper only fills steps nobody took, so the
  // kitchen and driver apps always win. Off unless ORDER_AUTOPILOT=1.
  if (env.ORDER_AUTOPILOT === '1') {
    const prepMs=Math.max(5000,Number(env.AUTO_PREP_MS||20000));
    const readyMs=Math.max(prepMs+5000,Number(env.AUTO_READY_MS||45000));
    const tickMs=Math.max(2000,Number(env.AUTO_TICK_MS||4000));
    const road=new Map();
    const posAt=(line,frac)=>{
      const segs=[];let total=0;
      for(let i=1;i<line.length;i++){const d=crowFlies({lat:line[i-1][1],lng:line[i-1][0]},{lat:line[i][1],lng:line[i][0]});segs.push(d);total+=d;}
      let want=Math.max(0,Math.min(1,frac))*total;
      for(let i=1;i<line.length;i++){
        if(want<=segs[i-1]||i===line.length-1){const t=segs[i-1]?Math.min(1,want/segs[i-1]):0;return{lat:line[i-1][1]+(line[i][1]-line[i-1][1])*t,lng:line[i-1][0]+(line[i][0]-line[i-1][0])*t};}
        want-=segs[i-1];
      }
      return{lat:line.at(-1)[1],lng:line.at(-1)[0]};
    };
    const pushLocation=async(orderId,lat,lng)=>{
      await store.put('location',orderId,{lat,lng,at:Date.now()});
      try{const a=await upstream('dispatch',`/assignments/${orderId}`);await upstream('dispatch','/location',{driverId:a.driver_id,orderId,lat,lng});}catch{/* the order page reads the platform store */}
    };
    const sweep=async()=>{
      const cs=(store.recentOrders?await store.recentOrders():await store.list('checkout')).slice(0,50);
      const now=Date.now();
      for(const c of cs){
        try{
          const order=await repo.getOrder(c.orderId);
          if(order.status!=='CONFIRMED'){road.delete(c.orderId);continue;}
          let f=await store.get('fulfillment',c.orderId);
          if(!f){f={stage:'CONFIRMED',events:[{stage:'CONFIRMED',at:new Date(now).toISOString(),by:'autopilot'}]};if(!await store.insert('fulfillment',c.orderId,f))continue;}
          if(f.stage==='DELIVERED'){road.delete(c.orderId);continue;}
          const elapsed=now-new Date(f.events[0].at).getTime();
          if(f.stage==='CONFIRMED'&&elapsed>=prepMs)await advanceOrder(c.orderId,'Kitchen');
          else if(f.stage==='PREPARING'&&elapsed>=readyMs)await advanceOrder(c.orderId,'Kitchen');
          else if(f.stage==='READY')await advanceOrder(c.orderId,'Dispatch');
          else if(f.stage==='OUT_FOR_DELIVERY'){
            let a=road.get(c.orderId);
            if(!a){
              const outEv=[...f.events].reverse().find(e=>e.stage==='OUT_FOR_DELIVERY');
              const to={lat:c.address.lat,lng:c.address.lng},pk=order.pickup||pickup;
              let line=[[pk.lng,pk.lat],[to.lng,to.lat]],driveSec=Math.max(60,crowFlies(pk,to)*1.35/1000/20*3600);
              try{const rt=extras?.routeLine?await extras.routeLine(pk,to):null;if(rt){line=rt.line.coordinates;driveSec=Math.max(60,rt.driveMin*60);}}catch{/* straight-line fallback */}
              a={line,driveSec,outAt:outEv?new Date(outEv.at).getTime():now};road.set(c.orderId,a);
            }
            const frac=(now-a.outAt)/(a.driveSec*1000);
            if(frac>=1){
              await pushLocation(c.orderId,c.address.lat,c.address.lng);
              await advanceOrder(c.orderId,'Driver',{cash:true}).catch(()=>{});
              road.delete(c.orderId);
            } else {
              const pos=posAt(a.line,frac);
              await pushLocation(c.orderId,pos.lat,pos.lng);
            }
          }
        }catch(err){log?.warn?.('autopilot.sweep',{orderId:c.orderId,err:String(err?.message||err)});}
      }
    };
    setInterval(()=>sweep().catch(()=>{}),tickMs).unref();
  }
  app.get('/api/orders',async req=>{const u=await current(req);const cs=(store.customerOrders?await store.customerOrders(u.id):(await store.list('checkout')).filter(c=>c.customerId===u.id)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,100);return{orders:await Promise.all(cs.map(present))};});
  app.get('/api/orders/:id',async req=>{const c=await owned(req,req.params.id),o=await present(c);return{...o,ahead:['CONFIRMED','PREPARING'].includes(o.stage)?await kitchen.aheadOf(c):0};});
  app.post('/api/orders/:id/cancel',async req=>{
    const checkout=await owned(req,req.params.id);
    const order=await repo.getOrder(checkout.orderId);
    const f=await store.get('fulfillment',checkout.orderId);
    if(order.status!=='CONFIRMED'||(f?.stage&&f.stage!=='CONFIRMED'))throw fail(409,'This order can no longer be cancelled.');
    await saga.cancel(checkout.orderId,{reason:'CUSTOMER_CANCELLED',restock:true});
    return present(checkout);
  });
  app.post('/api/operator/login',async req=>{
    const name=String(req.body?.name||'').trim().toLowerCase(),pin=req.body?.pin;
    if(typeof pin!=='string'||pin.length<4||pin.length>12)throw fail(401,'Name or PIN is incorrect.');
    const op=await store.get('operator',name);
    const hash=await scrypt(pin,op?.salt||'invalid-operator-salt',64);
    if(!op||!timingSafeEqual(hash,Buffer.from(op.hash,'hex')))throw fail(401,'Name or PIN is incorrect.');
    const token=randomBytes(32).toString('hex');
    await store.put('opsession',digest(token),{name:op.name,role:op.role,expires:Date.now()+43200000});
    return{token,name:op.name,role:op.role};
  });
  app.get('/api/operator/me',async req=>operator(req));
  app.get('/api/operator/orders',async req=>{await operator(req);const cs=(store.recentOrders?await store.recentOrders():await store.list('checkout')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,200);return{orders:await Promise.all(cs.map(present))};});
  // --- Admin view (admin role only): stock, drivers, payments, saga log ---
  app.get('/api/admin/stock',async req=>{await operator(req,['admin']);return upstream('menu','/stock');});
  app.post('/api/admin/stock',async req=>{
    await operator(req,['admin']);const{stockId,onHand}=req.body||{};
    if(typeof stockId!=='string'||!stockId||!Number.isInteger(onHand)||onHand<0||onHand>100000)throw fail(400,'stockId and an integer onHand 0-100000 are required.');
    return upstream('menu','/commands/stock-set',{stockId,onHand});
  });
  app.get('/api/admin/drivers',async req=>{await operator(req,['admin']);return upstream('dispatch','/drivers');});
  app.post('/api/admin/drivers',async req=>{
    await operator(req,['admin']);const{name,lat,lng}=req.body||{};
    if(typeof name!=='string'||name.trim().length<2||name.length>60||!finitePoint({lat,lng}))throw fail(400,'A driver name and valid coordinates are required.');
    return upstream('dispatch','/commands/driver-add',{name:name.trim(),lat,lng});
  });
  app.post('/api/admin/drivers/:id/status',async req=>{
    await operator(req,['admin']);const status=req.body?.status;
    if(!['OFFLINE','AVAILABLE'].includes(status))throw fail(400,'Status must be OFFLINE or AVAILABLE.');
    return upstream('dispatch','/commands/driver-status',{driverId:req.params.id,status});
  });
  app.get('/api/admin/payments',async req=>{await operator(req,['admin']);return{payments:await upstream('payment','/payments')};});
  app.get('/api/admin/sagas',async req=>{await operator(req,['admin']);return{sagas:await repo.listSagas(200)};});
  app.get('/api/admin/sagas/:id',async req=>{await operator(req,['admin']);return repo.sagaReport(req.params.id);});
  // One fulfillment step. Side effects are idempotent; a crash before the
  // compare-and-set can be retried. Shared by the operator route and the autopilot.
  async function advanceOrder(id, actorName, { cash = false } = {}) {
    const checkout=await store.get('checkout',id);if(!checkout)throw fail(404,'Order not found.');
    const order=await repo.getOrder(id);if(order.status!=='CONFIRMED')throw fail(409,'Only confirmed orders can be fulfilled.');
    const old=await store.get('fulfillment',id),stage=old?.stage||'CONFIRMED',next=transitions[stage];
    if(!next)throw fail(409,'Order changed. Refresh before continuing.');
    if(next==='PREPARING')await upstream('menu','/commands/consume',{orderId:id});
    if(next==='DELIVERED'){
      if(checkout.payment==='cod'&&cash!==true)throw fail(400,'Confirm cash was collected before completing delivery.');
      await upstream('dispatch','/commands/release',{orderId:id});
    }
    const value={stage:next,events:[...(old?.events||[]),{stage:next,at:new Date().toISOString(),by:actorName}],cashCollected:next==='DELIVERED'&&checkout.payment==='cod'};
    const saved=old?await store.cas('fulfillment',id,old,value):await store.insert('fulfillment',id,value);
    if(!saved)throw fail(409,'Order changed. Refresh before continuing.');
    return next;
  }
  app.post('/api/operator/orders/:id/advance',async req=>{
    const id=req.params.id,checkout=await store.get('checkout',id);if(!checkout)throw fail(404,'Order not found.');
    const old=await store.get('fulfillment',id),stage=old?.stage||'CONFIRMED',next=transitions[stage];
    if(req.body?.stage!==next||!next)throw fail(409,'Order changed. Refresh before continuing.');
    // Kitchen stages belong to the kitchen role, road stages to the driver role.
    let actor=null;
    if(['PREPARING','READY'].includes(next)){
      try{const u=await current(req);if(u.role==='business'&&u.restaurantId===(checkout.restaurantId||restaurantId))actor={name:u.name};}catch{/* fall through to operator check */}
    }
    if(!actor)actor=await operator(req,['PREPARING','READY'].includes(next)?['admin','kitchen']:['admin','driver']);
    await advanceOrder(id,actor.name,{cash:req.body.cashCollected===true});
    return present(checkout);
  });
  app.post('/api/operator/orders/:id/cancel',async req=>{
    await operator(req,['admin','kitchen']);
    const checkout=await store.get('checkout',req.params.id);if(!checkout)throw fail(404,'Order not found.');
    const order=await repo.getOrder(req.params.id);
    if(order.status!=='CONFIRMED')throw fail(409,'Only confirmed orders can be cancelled.');
    const f=await store.get('fulfillment',req.params.id),stage=f?.stage||'CONFIRMED';
    if(['OUT_FOR_DELIVERY','DELIVERED'].includes(stage))throw fail(409,'This order is already on the road.');
    // Stock is consumed when the kitchen starts preparing; cancelling after
    // that refunds and releases the driver but cannot un-cook the food.
    await saga.cancel(req.params.id,{reason:'KITCHEN_CANCELLED',restock:stage==='CONFIRMED'});
    return present(checkout);
  });
  app.post('/api/operator/orders/:id/location',async req=>{
    await operator(req,['admin','driver']);const checkout=await store.get('checkout',req.params.id);if(!checkout)throw fail(404,'Order not found.');
    const f=await store.get('fulfillment',req.params.id);if(f?.stage!=='OUT_FOR_DELIVERY')throw fail(409,'Start delivery before sharing location.');
    if(!finitePoint(req.body))throw fail(400,'Valid location required.');
    const a=await upstream('dispatch',`/assignments/${req.params.id}`);await upstream('dispatch','/location',{driverId:a.driver_id,orderId:req.params.id,lat:req.body.lat,lng:req.body.lng});await store.put('location',req.params.id,{lat:req.body.lat,lng:req.body.lng,at:Date.now()});return {ok:true};
  });
}
