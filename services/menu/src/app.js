import { protectInternal } from '../../../packages/security/index.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { ApiError } from './errors.js';

export function buildApp({ repo, devToggles = false, log = null }) {
  const app = Fastify({ logger: false, bodyLimit: 65536 });
  protectInternal(app);
  app.register(cors, { origin: false });
  const toggles = { failReserve: null };

  app.setErrorHandler((err, _req, reply) => {
    if (!(err instanceof ApiError)) log?.error('request.failed',{url:_req.url,err}); else log?.debug('request.rejected',{url:_req.url,code:err.code,message:err.message});
    if (err instanceof ApiError) {
      return reply.status(err.status).send({ error: err.code, message: err.message });
    }
    return reply.status(500).send({ error: 'INTERNAL', message: 'Service could not complete the request' });
  });

  app.get('/health', async () => ({ ok: true, service: 'menu' }));

  app.get('/menus/:restaurantId', async (req) => ({
    restaurantId: req.params.restaurantId,
    items: await repo.getMenu(req.params.restaurantId),
  }));

  app.get('/stock', async () => ({ stock: await repo.getStockLevels() }));

  app.post('/commands/reserve', async (req) => {
    const { orderId, lines } = req.body || {};
    if (!orderId || !Array.isArray(lines) || lines.length === 0) {
      return reply400(req, 'orderId and non-empty lines[] are required');
    }
    if (toggles.failReserve) {
      const code = toggles.failReserve;
      toggles.failReserve = null;
      throw new ApiError(409, code, `injected failure: ${code}`);
    }
    return repo.reserveStock({ orderId, lines });
  });

  app.post('/commands/consume', async req => {
    if (!req.body?.orderId) throw new ApiError(400, 'BAD_REQUEST', 'orderId required');
    return repo.consumeStock({orderId:req.body.orderId});
  });
  app.post('/commands/release', async (req) => {
    const { orderId } = req.body || {};
    if (!orderId) return reply400(req, 'orderId is required');
    return repo.releaseStock({ orderId });
  });

  app.post('/commands/stock-set', async (req) => {
    const { stockId, onHand } = req.body || {};
    if (typeof stockId !== 'string' || !stockId || !Number.isInteger(onHand) || onHand < 0 || onHand > 100000) {
      return reply400(req, 'stockId and an integer onHand 0-100000 are required');
    }
    return repo.setStock({ stockId, onHand });
  });

  if (devToggles) {
    app.post('/debug/toggles', async (req) => {
      Object.assign(toggles, req.body || {});
      return { toggles };
    });
  }

  function reply400(_req, msg) { throw new ApiError(400, 'BAD_REQUEST', msg); }
  return app;
}
