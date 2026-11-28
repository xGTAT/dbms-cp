/** In-memory stand-in implementing the same contract as repo.pg.js. */
import { ApiError } from './errors.js';

export function makeOrderMemoryRepo() {
  const orders = new Map();
  const sagas = new Map();
  const logs = [];
  const outbox = [];

  async function createOrder(o) {
    orders.set(o.orderId, { order_id: o.orderId, customer_id: o.customerId, restaurant_id: o.restaurantId, items: o.items, card_token: o.cardToken, pickup: o.pickup, dropoff: o.dropoff, status: 'PENDING', amount_minor: null, failure_reason: null });
  }
  async function getOrder(orderId) {
    const o = orders.get(orderId);
    if (!o) throw new ApiError(404, 'NOT_FOUND', `no order ${orderId}`);
    return { ...o };
  }
  async function setOrderStatus(orderId, status, failureReason = null, amountMinor = null) {
    const o = orders.get(orderId);
    if (!o) throw new ApiError(404, 'NOT_FOUND', `no order ${orderId}`);
    o.status = status;
    o.failure_reason = failureReason;
    if (amountMinor != null) o.amount_minor = amountMinor;
    outbox.push({ topic: `order.${status.toLowerCase()}`, payload: { orderId, status, failureReason } });
  }

  async function createSaga(orderId) { if(!sagas.has(orderId))sagas.set(orderId, { state: 'STARTED', failureReason: null }); }
  async function getSaga(orderId) { return sagas.get(orderId) ?? null; }
  async function setState(orderId, state, failureReason = null) { sagas.set(orderId, { state, failureReason }); }
  async function logStep(orderId, step, direction, status, attempt) { logs.push({ orderId, step, direction, status, attempt }); }
  async function listSteps(orderId) { return logs.filter((l) => l.orderId === orderId); }
  async function listActiveSagas() {
    return [...sagas.entries()]
      .filter(([, s]) => !['COMPLETED', 'CANCELLED'].includes(s.state))
      .map(([orderId]) => ({ orderId }));
  }
  async function sagaReport(orderId) {
    return { saga: await getSaga(orderId), steps: await listSteps(orderId) };
  }
  async function listSagas(limit = 200) {
    return [...sagas.entries()].slice(0, limit).map(([orderId, s]) => ({
      orderId, state: s.state, failureReason: s.failureReason,
      orderStatus: orders.get(orderId)?.status ?? null,
      amountMinor: orders.get(orderId)?.amount_minor ?? null,
    }));
  }
  // Single-process test repo: the lease is a no-op pass-through.
  async function withSagaLock(_orderId, fn) { return fn(); }

  return {
    createOrder, getOrder, setOrderStatus,
    createSaga, getSaga, setState, logStep, listSteps, listActiveSagas, sagaReport,
    listSagas, withSagaLock,
    _outbox: outbox,
    close: async () => {},
  };
}
