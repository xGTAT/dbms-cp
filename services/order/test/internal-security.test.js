import {it,expect} from 'vitest';
import Fastify from 'fastify';
import {protectInternal} from '../../../packages/security/index.js';
it('private service commands require a constant-time checked token',async()=>{
 const app=Fastify();protectInternal(app,{SERVICE_TOKEN:'private-token-123'});app.get('/health',async()=>({ok:true}));app.post('/commands/x',async()=>({ok:true}));
 expect((await app.inject('/health')).statusCode).toBe(200);
 expect((await app.inject({method:'POST',url:'/commands/x'})).statusCode).toBe(401);
 expect((await app.inject({method:'POST',url:'/commands/x',headers:{'x-service-token':'private-token-123'}})).statusCode).toBe(200);
 expect((await app.inject({method:'POST',url:'/commands/x',headers:{'x-service-token':'é'.repeat(17)}})).statusCode).toBe(401);await app.close();
});
it('production internal service refuses an absent token',()=>{
 expect(()=>protectInternal(Fastify(),{NODE_ENV:'production'})).toThrow(/Strong SERVICE_TOKEN/);
});
