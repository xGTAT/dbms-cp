import { protectInternal } from '../../../packages/security/index.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { ApiError } from './errors.js';

export function buildApp({ repo, realtime, devToggles = false, log = null }) {
  const app = Fastify({ logger: false, bodyLimit: 65536 });
  protectInternal(app);
  app.register(cors, { origin: false });
  const toggles = { failAssign: null };

  app.setErrorHandler((err, _req, reply) => {
    if (!(err instanceof ApiError)) log?.error('request.failed',{url:_req.url,err}); else log?.debug('request.rejected',{url:_req.url,code:err.code,message:err.message});
    if (err instanceof ApiError) return reply.status(err.status).send({ error: err.code, message: err.message });
    return reply.status(500).send({ error: 'INTERNAL', message: 'Service could not complete the request' });
  });

  app.get('/health', async () => ({ ok: true, service: 'dispatch', realtime: realtime.mode }));
  app.get('/drivers', async () => ({ drivers: await repo.listDrivers() }));
  app.get('/assignments/:orderId', async (req) => repo.getAssignment(req.params.orderId));

  app.post('/commands/assign', async (req) => {
    const { orderId, pickup } = req.body || {};
    if (!orderId || !pickup || typeof pickup.lat !== 'number' || typeof pickup.lng !== 'number') {
      throw new ApiError(400, 'BAD_REQUEST', 'orderId and pickup {lat,lng} are required');
    }
    if (toggles.failAssign) {
      const code = toggles.failAssign;
      toggles.failAssign = null;
      throw new ApiError(409, code, `injected failure: ${code}`);
    }
    return repo.assignDriver({ orderId, pickup });
  });

  app.post('/commands/release', async (req) => {
    const { orderId } = req.body || {};
    if (!orderId) throw new ApiError(400, 'BAD_REQUEST', 'orderId is required');
    return repo.releaseDriver({ orderId });
  });

  app.post('/commands/driver-add', async (req) => {
    const { name, lat, lng } = req.body || {};
    if (typeof name !== 'string' || name.trim().length < 2 || name.length > 60
      || typeof lat !== 'number' || Math.abs(lat) > 90 || typeof lng !== 'number' || Math.abs(lng) > 180) {
      throw new ApiError(400, 'BAD_REQUEST', 'A driver name and valid lat/lng are required');
    }
    return repo.addDriver({ name: name.trim(), lat, lng });
  });

  app.post('/commands/driver-status', async (req) => {
    const { driverId, status } = req.body || {};
    if (!driverId || !['OFFLINE', 'AVAILABLE'].includes(status)) {
      throw new ApiError(400, 'BAD_REQUEST', 'driverId and status OFFLINE|AVAILABLE are required');
    }
    return repo.setDriverStatus({ driverId, status });
  });

  app.post('/location', async (req) => {
    const { driverId, orderId, lat, lng, speed, heading } = req.body || {};
    if (!driverId || typeof lat !== 'number' || typeof lng !== 'number') {
      throw new ApiError(400, 'BAD_REQUEST', 'driverId, lat and lng are required');
    }
    await repo.updateLocation({ driverId, orderId, lat, lng });
    if (orderId) {
      await realtime.publish(orderId, { lat, lng, speed, heading, driverId, ts: Date.now() });
    }
    return { ok: true };
  });

  if (devToggles) {
    app.post('/debug/toggles', async (req) => {
      Object.assign(toggles, req.body || {});
      return { toggles };
    });
    app.post('/debug/seed-drivers', async (req) => {
      await repo.seedDrivers(req.body?.drivers || []);
      return { ok: true };
    });
  }

  return app;
}
