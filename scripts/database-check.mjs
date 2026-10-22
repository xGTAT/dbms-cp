/** Disposable CI databases only. Creates unique rows, never truncates shared tables. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connectPg } from '../services/dispatch/src/repo.pg.js';
import { connectOrderPg } from '../services/order/src/repo.pg.js';
import { connectPlatformStore } from '../services/order/src/platform-store.js';
import { connectMysql } from '../services/payment/src/repo.mysql.js';
import { createMockGateway } from '../services/payment/src/gateway.js';
import pg from 'pg';
if(process.env.ALLOW_DISPOSABLE_DB_TESTS!=='1')throw new Error('Run only on disposable databases with ALLOW_DISPOSABLE_DB_TESTS=1');
const dispatch=await connectPg(process.env),order=await connectOrderPg(process.env),store=await connectPlatformStore(process.env),payment=await connectMysql({...process.env,__gateway:createMockGateway()});
const pool=new pg.Pool({host:process.env.PGHOST,port:Number(process.env.PGPORT||5432),user:process.env.PGUSER||'postgres',password:process.env.PGPASSWORD,database:process.env.PGDATABASE_DISPATCH||'dispatch'});
try{
 const id=randomUUID(),customerId=randomUUID();
 const checkout={orderId:id,customerId,items:[],address:{line:'CI test'},totalMinor:10000};
 const payload={orderId:id,customerId,restaurantId:'ci',items:[],cardToken:'cod',pickup:{lat:18.46,lng:73.86},dropoff:{lat:18.47,lng:73.87}};
 assert.equal(await order.createCheckout({keyId:id,fingerprint:'abc',checkout,order:payload}),true);
 assert.equal(await order.createCheckout({keyId:id,fingerprint:'abc',checkout,order:payload}),false);
 assert.equal((await store.get('checkout',id)).orderId,id);
 assert.equal((await order.getSaga(id)).state,'STARTED');
 await order.setOrderStatus(id,'CONFIRMED',null,10000);assert.equal(Number((await order.getOrder(id)).amount_minor),10000);
 assert.equal(await store.insert('cas',id,{stage:'READY'}),true);assert.equal(await store.cas('cas',id,{stage:'READY'},{stage:'DELIVERED'}),true);assert.equal(await store.cas('cas',id,{stage:'READY'},{stage:'DELIVERED'}),false);
 const driverId=randomUUID();await pool.query(`INSERT INTO driver(driver_id,name,status,last_location,last_seen_at) VALUES ($1,'CI partner','AVAILABLE',ST_MakePoint(73.86,18.46)::geography,now())`,[driverId]);
 const a=await dispatch.assignDriver({orderId:id,pickup:{lat:18.46,lng:73.86}});assert.ok(a.driver||a.driver_id);
 const replay=await dispatch.assignDriver({orderId:id,pickup:{lat:18.46,lng:73.86}});assert.equal(replay.replayed,true);
 await dispatch.releaseDriver({orderId:id});assert.equal((await dispatch.releaseDriver({orderId:id})).released,0);
 await payment.authorize({orderId:id,customerId,amountMinor:10000,cardToken:'tok_ok'});await payment.capture({orderId:id});await payment.refund({orderId:id});const p=await payment.getPayment(id);assert.equal(p.status,'REFUNDED');assert.deepEqual(p.ledger.map(x=>x.kind),['AUTH','CAPTURE','REFUND']);
 console.log('PASS: real PostgreSQL order/atomic checkout/session CAS, PostGIS assignment/replay/release, MySQL capture/refund/ledger');
}finally{await Promise.all([dispatch.close(),order.close(),store.close(),payment.close(),pool.end()]);}
