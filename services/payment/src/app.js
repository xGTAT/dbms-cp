import { protectInternal } from '../../../packages/security/index.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { ApiError } from './errors.js';

export function buildApp({ repo, devToggles = false, log = null }) {
  const app = Fastify({ logger: false, bodyLimit: 65536 });
  protectInternal(app);
  app.register(cors, { origin: false });
  const toggles = { failNext: null };

  app.setErrorHandler((err, _req, reply) => {
    if (!(err instanceof ApiError)) log?.error('request.failed',{url:_req.url,err}); else log?.debug('request.rejected',{url:_req.url,code:err.code,message:err.message});
    if (err instanceof ApiError) return reply.status(err.status).send({ error: err.code, message: err.message });
    return reply.status(500).send({ error: 'INTERNAL', message: 'Service could not complete the request' });
  });

  app.get('/health', async () => ({ ok: true, service: 'payment' }));
  app.get('/payments', async (req) => repo.listPayments(Math.min(Number(req.query?.limit) || 100, 500)));
  app.get('/payments/:orderId', async (req) => repo.getPayment(req.params.orderId));

  app.post('/commands/authorize', async (req) => {
    const { orderId, customerId, amountMinor, currency, cardToken } = req.body || {};
    if (!orderId || !customerId || !Number.isInteger(amountMinor) || !cardToken) {
      throw new ApiError(400, 'BAD_REQUEST', 'orderId, customerId, integer amountMinor and cardToken are required');
    }
    return repo.authorize({ orderId, customerId, amountMinor, currency, cardToken });
  });
  app.post('/commands/capture', async (req) => requireOrder(req) && repo.capture({ orderId: req.body.orderId }));
  app.post('/commands/void', async (req) => requireOrder(req) && repo.voidAuthorization({ orderId: req.body.orderId }));
  app.post('/commands/refund', async (req) => requireOrder(req) && repo.refund({ orderId: req.body.orderId }));

  if (devToggles) {
    app.post('/debug/toggles', async (req) => {
      Object.assign(toggles, req.body || {});
      return { toggles };
    });
  }

  function requireOrder(req) {
    if (!req.body?.orderId) throw new ApiError(400, 'BAD_REQUEST', 'orderId is required');
    return true;
  }
  return app;
}
