import { describe,it,expect,beforeAll,afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { makeOrderMemoryRepo } from '../src/repo.memory.js';
import { memoryPlatformStore } from '../src/platform-store.js';
import { createOrderSaga } from '../src/orchestrator.js';
import { createClients } from '../src/client.js';
import { buildApp as buildMenu } from '../../menu/src/app.js';
import { makeMemoryRepo as menuRepo } from '../../menu/src/repo.memory.js';
import { menuItems,stockLevels,restaurants } from '../../menu/src/seed-data.js';
import { buildApp as buildDispatch } from '../../dispatch/src/app.js';
import { makeMemoryRepo as dispatchRepo } from '../../dispatch/src/repo.memory.js';
import { createRealtime } from '../../dispatch/src/realtime.js';
let app,menu,dispatch,cookie,otherCookie,orderId,store,repo,mr;
const address={line:'42 Integration Test Street, Pune',phone:'9876543210',lat:18.4700,lng:73.8760};
const items=[{itemId:'item_margherita',qty:1,modifiers:[{group:'Crust',optionId:'thin'}]}];
const operator={authorization:'Bearer testing-operator-token'};
const send=(method,url,payload,headers={})=>app.inject({method,url,payload,headers:{'content-type':'application/json',...headers}});
beforeAll(async()=>{
 mr=menuRepo();await mr.seed({menuItems,stockLevels,restaurants});menu=buildMenu({repo:mr});await menu.listen({host:'127.0.0.1',port:0});
 const dr=dispatchRepo();await dr.seedDrivers([{name:'Test partner',lat:18.464,lng:73.8685}]);dispatch=buildDispatch({repo:dr,realtime:createRealtime()});await dispatch.listen({host:'127.0.0.1',port:0});
 const env={MENU_URL:`http://127.0.0.1:${menu.server.address().port}`,DISPATCH_URL:`http://127.0.0.1:${dispatch.server.address().port}`,OPERATOR_TOKEN:'testing-operator-token'};
 store=memoryPlatformStore();repo=makeOrderMemoryRepo();const clients=createClients({menuUrl:env.MENU_URL,dispatchUrl:env.DISPATCH_URL,paymentUrl:'http://127.0.0.1:1'});
 app=buildApp({repo,saga:createOrderSaga({repo,clients}),platform:{store,env}});await app.ready();
});
afterAll(async()=>{await Promise.all([app.close(),menu.close(),dispatch.close()]);});
describe('platform security and customer lifecycle',()=>{
 it('blocks anonymous order listing',async()=>expect((await send('GET','/api/orders')).statusCode).toBe(401));
 it('registers with an HttpOnly session, without exposing password hashes',async()=>{
 const r=await send('POST','/api/auth/register',{name:'Customer One',email:'one@example.test',password:'correct-password-123'});expect(r.statusCode).toBe(200);expect(r.headers['set-cookie']).toContain('HttpOnly');expect(r.body).not.toContain('hash');cookie=r.headers['set-cookie'].split(';')[0];
 const r2=await send('POST','/api/auth/register',{name:'Customer Two',email:'two@example.test',password:'correct-password-456'});otherCookie=r2.headers['set-cookie'].split(';')[0];
 });
 it('rejects wrong credentials and cross-site mutations',async()=>{
 expect((await send('POST','/api/auth/login',{email:'one@example.test',password:'wrong-password'})).statusCode).toBe(401);
 expect((await send('PUT','/api/me/address',address,{cookie,origin:'https://attacker.invalid'})).statusCode).toBe(403);
 });
 it('validates delivery coordinates and minimum address length',async()=>{
 expect((await send('PUT','/api/me/address',{...address,lat:200},{cookie})).statusCode).toBe(400);
 expect((await send('PUT','/api/me/address',address,{cookie})).json().user.address.line).toBe(address.line);
 });
 it('rejects malformed quantities, unknown groups and out-of-area checkout',async()=>{
 const h={cookie,'idempotency-key':'quantity-check-12345'};
 expect((await send('POST','/api/orders',{items:[{...items[0],qty:-1}],address},h)).statusCode).toBe(400);
 expect((await send('POST','/api/orders',{items:[{...items[0],modifiers:[...items[0].modifiers,{group:'Bad',optionId:'free'}]}],address},h)).statusCode).toBe(400);
 expect((await send('POST','/api/orders',{items,address:{...address,lat:20}},h)).statusCode).toBe(400);
 });
 it('creates a COD order with server prices and no card gateway call',async()=>{
 const r=await send('POST','/api/orders',{items,address,totalMinor:1,payment:'cod'},{cookie,'idempotency-key':'checkout-once-12345'});expect(r.statusCode).toBe(202);orderId=r.json().orderId;
 for(let i=0;i<30;i++){if((await repo.getOrder(orderId)).status==='CONFIRMED')break;await new Promise(r=>setTimeout(r,10));}
 const o=(await send('GET',`/api/orders/${orderId}`,null,{cookie})).json();expect(o.status).toBe('CONFIRMED');expect(o.subtotalMinor).toBe(29900);expect(o.taxMinor).toBe(1495);expect(o.totalMinor).toBe(31395);expect(o.driver.name).toBe('Test partner');expect(o.driver.lat).toBeUndefined();expect(o.card_token).toBeUndefined();
 });
 it('replays identical checkout and rejects changed-payload replay',async()=>{
 const h={cookie,'idempotency-key':'checkout-once-12345'};
 expect((await send('POST','/api/orders',{items,address,payment:'cod'},h)).json().orderId).toBe(orderId);
 expect((await send('POST','/api/orders',{items:[{...items[0],qty:2}],address,payment:'cod'},h)).statusCode).toBe(409);
 });
 it('isolates orders between accounts and removes legacy unauthenticated routes',async()=>{
 expect((await send('GET',`/api/orders/${orderId}`,null,{cookie:otherCookie})).statusCode).toBe(404);
 expect((await send('GET','/api/orders',null,{cookie:otherCookie})).json().orders).toEqual([]);
 expect((await send('GET',`/orders/${orderId}`)).statusCode).toBe(404);
 expect((await send('GET',`/orders/${orderId}/saga`)).statusCode).toBe(404);
 });
 it('protects operator access and fulfillment transition ordering',async()=>{
 expect((await send('GET','/api/operator/orders')).statusCode).toBe(401);
 expect((await send('POST',`/api/operator/orders/${orderId}/advance`,{stage:'DELIVERED'},operator)).statusCode).toBe(409);
 });
 it('consumes stock exactly once, shares only fresh GPS and completes cash fulfillment',async()=>{
 for(const stage of ['PREPARING','READY','OUT_FOR_DELIVERY'])expect((await send('POST',`/api/operator/orders/${orderId}/advance`,{stage},operator)).statusCode).toBe(200);
 expect((await mr.getStockLevels()).find(s=>s._id==='rest_42:pizza_base').onHand).toBe(19);
 expect((await send('POST',`/api/operator/orders/${orderId}/location`,{lat:18.47,lng:73.87},operator)).statusCode).toBe(200);
 expect((await send('GET',`/api/orders/${orderId}`,null,{cookie})).json().driver.lat).toBe(18.47);
 expect((await send('POST',`/api/operator/orders/${orderId}/advance`,{stage:'DELIVERED'},operator)).statusCode).toBe(400);
 expect((await send('POST',`/api/operator/orders/${orderId}/advance`,{stage:'DELIVERED',cashCollected:true},operator)).json().stage).toBe('DELIVERED');
 });
 it('expires sessions and signs out by deleting the server-side token',async()=>{
 const before=(await store.list('session')).length;expect((await send('POST','/api/auth/logout',{}, {cookie})).statusCode).toBe(200);expect((await store.list('session')).length).toBe(before-1);expect((await send('GET','/api/me',null,{cookie})).statusCode).toBe(401);
 });
 it('fails closed on weak production config',()=>{
 expect(()=>buildApp({repo,saga:{},platform:{store,env:{NODE_ENV:'production'}}})).toThrow(/Production requires/);
 });
 it('sets browser security headers and no-store for personal data',async()=>{
 const r=await send('GET','/api/config');expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");expect(r.headers['cache-control']).toBe('no-store');
 });
});

describe('service and account safety contracts',()=>{
 it('stores only salted password hashes and hashed session identifiers',async()=>{
   const users=await store.list('user');expect(users[0].hash).toMatch(/^[a-f0-9]{128}$/);expect(users[0].salt).toHaveLength(32);expect(JSON.stringify(users)).not.toContain('correct-password');
 });
 it('handles malicious user text as inert data and unicode operator tokens without crashing',async()=>{
   const r=await send('POST','/api/auth/register',{name:'<img src=x onerror=alert(1)>',email:'xss@example.test',password:'safe-long-passphrase'});expect(r.statusCode).toBe(200);const c=r.headers['set-cookie'].split(';')[0];
   expect((await send('GET','/api/me',null,{cookie:c})).json().user.name).toContain('<img');
   expect((await send('GET','/api/operator/orders',null,{authorization:'Bearer '+'é'.repeat(22)})).statusCode).toBe(401);
 });
 it('rejects huge bodies and non-JSON mutations',async()=>{
   expect((await send('POST','/api/auth/login',{email:'a'.repeat(700000),password:'not-an-account'})).statusCode).toBe(413);
   const r=await app.inject({method:'POST',url:'/api/auth/login',headers:{'content-type':'text/plain'},payload:'text'});expect(r.statusCode).toBe(415);
 });
 it('expired sessions cannot be used',async()=>{
   const r=await send('POST','/api/auth/login',{email:'two@example.test',password:'correct-password-456'});const c=r.headers['set-cookie'].split(';')[0];
   const {createHash}=await import('node:crypto');const id=createHash('sha256').update(c.slice(8)).digest('hex');await store.put('session',id,{email:'two@example.test',expires:0});
   expect((await send('GET','/api/me',null,{cookie:c})).statusCode).toBe(401);
 });
 describe('group orders and kitchen queue',()=>{
  const reg=async(n)=>{const r=await send('POST','/api/auth/register',{name:n,email:`${n.toLowerCase()}-grp@example.test`,password:'group-passphrase-123'});return{cookie:r.headers['set-cookie'].split(';')[0]};};
  it('splits one shared order by person and places it once everyone paid',async()=>{
    const host=await reg('Hana'),friend=await reg('Ravi'),H={cookie:host.cookie},F={cookie:friend.cookie};
    const g=(await send('POST','/api/groups',{restaurantId:'rest_42'},H)).json();expect(g.code).toHaveLength(6);
    expect((await send('GET',`/api/groups/${g.code}`,undefined,F)).json().member).toBe(false);
    expect((await send('POST',`/api/groups/${g.code}/join`,{},F)).statusCode).toBe(200);
    await send('POST',`/api/groups/${g.code}/lines`,items[0],H);
    const v=(await send('POST',`/api/groups/${g.code}/lines`,{...items[0],qty:2},F)).json();
    const shares=Object.fromEntries(v.shares.map(x=>[x.name,x.subtotalMinor]));expect(shares.Ravi).toBe(shares.Hana*2);
    expect((await send('POST',`/api/groups/${g.code}/pay`,{},F)).statusCode).toBe(409);
    expect((await send('POST',`/api/groups/${g.code}/lock`,{address},F)).statusCode).toBe(403);
    expect((await send('POST',`/api/groups/${g.code}/lock`,{address},H)).statusCode).toBe(200);
    expect((await send('POST',`/api/groups/${g.code}/lines`,items[0],F)).statusCode).toBe(409);
    const mid=(await send('POST',`/api/groups/${g.code}/pay`,{},F)).json();expect(mid.status).toBe('LOCKED');expect(mid.order).toBeNull();
    const done=(await send('POST',`/api/groups/${g.code}/pay`,{},H)).json();expect(done.status).toBe('PLACED');expect(done.order.orderId).toBeTruthy();
    const checkout=await store.get('checkout',done.order.orderId);expect(checkout.group.shares.map(x=>x.amountMinor).sort()).toEqual([shares.Hana,shares.Ravi].sort());
    expect(checkout.subtotalMinor).toBe(shares.Hana+shares.Ravi);expect(checkout.totalMinor).toBe(shares.Hana+shares.Ravi+Math.round((shares.Hana+shares.Ravi)*0.05));
    expect((await send('GET',`/api/groups/${g.code}`,undefined,F)).json().order.stage).toBeTruthy();
  });
  it('reports a live queue per restaurant',async()=>{
    const q=(await send('GET','/api/queues')).json().queues.rest_42;expect(q.ahead).toBeGreaterThanOrEqual(0);expect(q.etaMin).toBeGreaterThanOrEqual(q.prepMin);
  });
 });
});
