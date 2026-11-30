import { describe,it,expect,afterAll } from 'vitest';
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
import { buildApp as buildPayment } from '../../payment/src/app.js';
import { makeMemoryRepo as paymentRepo } from '../../payment/src/repo.memory.js';
import { createMockGateway } from '../../payment/src/gateway.js';
const address={line:'42 Integration Test Street, Pune',phone:'9876543210',lat:18.4700,lng:73.8760};
const items=[{itemId:'item_margherita',qty:1,modifiers:[{group:'Crust',optionId:'thin'}]}];
const open=[];
async function stack(chargeLimitMinor){
 const mr=menuRepo();await mr.seed({menuItems,stockLevels,restaurants});const menu=buildMenu({repo:mr});await menu.listen({host:'127.0.0.1',port:0});
 const dr=dispatchRepo();await dr.seedDrivers([{name:'Test partner',lat:18.464,lng:73.8685}]);const dispatch=buildDispatch({repo:dr,realtime:createRealtime()});await dispatch.listen({host:'127.0.0.1',port:0});
 const pr=paymentRepo({gateway:createMockGateway({chargeLimitMinor})});const payment=buildPayment({repo:pr});await payment.listen({host:'127.0.0.1',port:0});
 const url=a=>`http://127.0.0.1:${a.server.address().port}`;
 const env={MENU_URL:url(menu),DISPATCH_URL:url(dispatch),PAYMENT_URL:url(payment),OPERATOR_TOKEN:'testing-operator-token'};
 const repo=makeOrderMemoryRepo();const clients=createClients({menuUrl:env.MENU_URL,dispatchUrl:env.DISPATCH_URL,paymentUrl:env.PAYMENT_URL});
 const app=buildApp({repo,saga:createOrderSaga({repo,clients}),platform:{store:memoryPlatformStore(),env}});await app.ready();
 open.push(app,menu,dispatch,payment);
 const send=(m,u,p,h={})=>app.inject({method:m,url:u,payload:p,headers:{'content-type':'application/json',...h}});
 const r=await send('POST','/api/auth/register',{name:'Pay Tester',email:`p${Math.random()}@example.test`,password:'correct-password-123'});
 const cookie=r.headers['set-cookie'].split(';')[0];
 return {send,cookie,repo,mr,pr};
}
async function place(s,key){
 const r=await s.send('POST','/api/orders',{items,address,payment:'mock'},{cookie:s.cookie,'idempotency-key':key});expect(r.statusCode).toBe(202);const id=r.json().orderId;
 for(let i=0;i<60;i++){const st=(await s.repo.getOrder(id)).status;if(st!=='PENDING')break;await new Promise(r=>setTimeout(r,10));}
 return id;
}
afterAll(async()=>{await Promise.all(open.map(a=>a.close()));});
describe('mock payment (transactional ledger, no real card data)',()=>{
 it('holds then captures atomically and records an append-only ledger',async()=>{
  const s=await stack(500000);const id=await place(s,'mock-pay-success-12345');
  const o=(await s.send('GET',`/api/orders/${id}`,null,{cookie:s.cookie})).json();
  expect(o.status).toBe('CONFIRMED');expect(o.payment.method).toBe('mock');expect(o.payment.status).toBe('CAPTURED');
  expect(o.payment.ledger.map(l=>l.kind)).toEqual(['AUTH','CAPTURE']);expect(o.payment.ledger[0].amountMinor).toBe(o.totalMinor);
  const raw=JSON.stringify(o);expect(raw).not.toContain('tok_mock');
 });
 it('rolls back everything when the test gateway declines',async()=>{
  const s=await stack(100);const id=await place(s,'mock-pay-decline-12345');
  const o=(await s.send('GET',`/api/orders/${id}`,null,{cookie:s.cookie})).json();
  expect(o.status).toBe('CANCELLED');expect(o.failureReason).toBe('LIMIT_EXCEEDED');expect(o.payment.status).toBe('NOT_CHARGED');expect(o.driver).toBeNull();
  const stockRow=(await s.mr.getStockLevels()).find(x=>x.reserved>0);expect(stockRow).toBeUndefined();
  await expect(s.pr.getPayment(id)).rejects.toMatchObject({status:404});
 });
 it('does not charge twice when the same checkout key is replayed',async()=>{
  const s=await stack(500000);const id=await place(s,'mock-pay-replay-123456');
  const again=await s.send('POST','/api/orders',{items,address,payment:'mock'},{cookie:s.cookie,'idempotency-key':'mock-pay-replay-123456'});
  expect(again.json().orderId).toBe(id);expect((await s.pr.getPayment(id)).ledger).toHaveLength(2);
 });
});
