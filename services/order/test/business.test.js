import { describe,it,expect,beforeAll,afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { makeOrderMemoryRepo } from '../src/repo.memory.js';
import { memoryPlatformStore } from '../src/platform-store.js';
import { createOrderSaga } from '../src/orchestrator.js';
import { createClients } from '../src/client.js';
import { buildApp as buildMenu } from '../../menu/src/app.js';
import { makeMemoryRepo as menuRepo } from '../../menu/src/repo.memory.js';
import { allMenuItems,stockLevels,restaurants } from '../../menu/src/seed-data.js';
import { buildApp as buildDispatch } from '../../dispatch/src/app.js';
import { makeMemoryRepo as dispatchRepo } from '../../dispatch/src/repo.memory.js';
import { createRealtime } from '../../dispatch/src/realtime.js';
let app,menu,dispatch,store,repo,mr;
const address={line:'42 Integration Test Street, Pune',phone:'9876543210',lat:18.4700,lng:73.8760};
const send=(method,url,payload,headers={})=>app.inject({method,url,payload,headers:{'content-type':'application/json',...headers}});
beforeAll(async()=>{
 mr=menuRepo();await mr.seed({menuItems:allMenuItems(),stockLevels,restaurants});menu=buildMenu({repo:mr});await menu.listen({host:'127.0.0.1',port:0});
 const dr=dispatchRepo();await dr.seedDrivers([{name:'Test partner',lat:18.464,lng:73.8685}]);dispatch=buildDispatch({repo:dr,realtime:createRealtime()});await dispatch.listen({host:'127.0.0.1',port:0});
 const env={MENU_URL:`http://127.0.0.1:${menu.server.address().port}`,DISPATCH_URL:`http://127.0.0.1:${dispatch.server.address().port}`,OPERATOR_TOKEN:'testing-operator-token'};
 store=memoryPlatformStore();repo=makeOrderMemoryRepo();const clients=createClients({menuUrl:env.MENU_URL,dispatchUrl:env.DISPATCH_URL,paymentUrl:'http://127.0.0.1:1'});
 app=buildApp({repo,saga:createOrderSaga({repo,clients}),platform:{store,env}});await app.ready();
});
afterAll(async()=>{await Promise.all([app.close(),menu.close(),dispatch.close()]);});

const biz={name:'Owner One',email:'owner@example.test',password:'owner-password-123',restaurant:{name:'Corner Tiffins',cuisine:'Maharashtrian',area:'Kothrud',address:'Paud Road, Kothrud, Pune',phone:'9876500011',lat:18.5074,lng:73.8077,prepMinutes:20,veg:true}};
describe('restaurant registration and listings',()=>{
 let ownerCookie,rid,itemId,customer;
 it('lists restaurants with item counts and serves a listed menu',async()=>{
  const r=(await send('GET','/api/restaurants')).json();expect(r.restaurants.some(x=>x.itemCount>5)).toBe(true);
  const m=(await send('GET','/api/restaurants/'+r.restaurants.find(x=>x.itemCount>5)._id)).json();expect(m.items.length).toBeGreaterThan(5);
 });
 it('registers a business owner and publishes a menu item',async()=>{
  const r=await send('POST','/api/business/register',biz);expect(r.statusCode).toBe(200);ownerCookie=r.headers['set-cookie'].split(';')[0];rid=r.json().user.restaurantId;expect(r.json().user.role).toBe('business');
  const added=await send('POST','/api/business/items',{name:'Sabudana Khichdi',basePrice:9000,category:'Breakfast',diet:'veg'},{cookie:ownerCookie});expect(added.statusCode).toBe(200);
  const m=(await send('GET','/api/restaurants/'+rid)).json();expect(m.items.map(x=>x.name)).toContain('Sabudana Khichdi');itemId=m.items[0]._id;
 });
 it('blocks customers from business routes',async()=>{
  const c=await send('POST','/api/auth/register',{name:'Customer One',email:'c1@example.test',password:'correct-password-123'});customer=c.headers['set-cookie'].split(';')[0];
  expect((await send('GET','/api/business/orders',null,{cookie:customer})).statusCode).toBeGreaterThanOrEqual(401);
  expect((await send('POST','/api/business/items',{name:'X',price:10,category:'Y',diet:'veg'},{cookie:customer})).statusCode).toBeGreaterThanOrEqual(401);
 });
 it('takes an order for a listed restaurant and shows it to its owner',async()=>{
  const o=await send('POST','/api/orders',{restaurantId:rid,items:[{itemId,qty:2,modifiers:[]}],address:{...address,lat:18.51,lng:73.81}},{cookie:customer,'idempotency-key':'listed-order-key-0001'});expect(o.statusCode).toBe(202);
  await new Promise(r=>setTimeout(r,400));
  const list=(await send('GET','/api/business/orders',null,{cookie:ownerCookie})).json();expect(JSON.stringify(list)).toContain('Sabudana Khichdi');
 });
});
