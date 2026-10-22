import { timingSafeEqual } from 'node:crypto';
export function protectInternal(app, env = process.env) {
  if (env.NODE_ENV === 'production' && (!env.SERVICE_TOKEN || env.SERVICE_TOKEN.length < 32)) throw new Error('Strong SERVICE_TOKEN required');
  app.addHook('onRequest', async (req,reply) => {
    if (req.url === '/health') return;
    const expected=env.SERVICE_TOKEN;
    if (!expected) return; // legacy tests / loopback-only development
    const supplied=String(req.headers['x-service-token']||'');
    if(Buffer.byteLength(supplied)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))return reply.status(401).send({error:'UNAUTHORIZED',message:'Service authentication required'});
  });
}
