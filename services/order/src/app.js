import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ApiError } from './errors.js';

export function buildApp({ repo, saga, captureBeforeAssign = false }) {
  const app = Fastify({ logger: false });
  app.register(cors, { origin: true });
  const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../web');
  app.register(fastifyStatic, { root: webRoot });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ApiError) return reply.status(err.status).send({ error: err.code, message: err.message });
    return reply.status(500).send({ error: 'INTERNAL', message: err.message });
  });

  app.get('/health', async () => ({ ok: true, service: 'order' }));

  app.post('/orders', async (req, reply) => {
    const { customerId, restaurantId, items, cardToken, pickup, dropoff } = req.body || {};
    if (!customerId || !restaurantId || !Array.isArray(items) || !items.length || !cardToken || !pickup) {
      throw new ApiError(400, 'BAD_REQUEST', 'customerId, restaurantId, items[], cardToken and pickup are required');
    }
    const order = { orderId: randomUUID(), customerId, restaurantId, items, cardToken, pickup, dropoff };
    await repo.createOrder(order);
    // Return PENDING immediately; the saga runs in the background and the
    // client learns the outcome by polling or via realtime status updates.
    saga.execute(order, { captureBeforeAssign }).catch((err) => {
      app.log?.error?.(err);
      console.error('saga crashed', order.orderId, err);
    });
    return reply.status(202).send({ orderId: order.orderId, status: 'PENDING' });
  });

  app.get('/orders/:orderId', async (req) => {
    const order = await repo.getOrder(req.params.orderId);
    const { saga: sagaState } = await repo.sagaReport(req.params.orderId);
    return { ...order, saga: sagaState };
  });

  app.get('/orders/:orderId/saga', async (req) => repo.sagaReport(req.params.orderId));

  return app;
}
