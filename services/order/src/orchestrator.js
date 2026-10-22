/**
 * Saga step definitions for the delivery order flow, wired over HTTP commands.
 *
 * Undo for AUTHORIZE_PAYMENT is void-OR-refund: if the payment was already
 * captured (the SAGA_CAPTURE_BEFORE_ASSIGN variant), a void is a CONFLICT and
 * the compensation falls back to a refund. That is the brief's original
 * "charge first" order demonstrated with the correct undo.
 */
import { createOrchestrator } from '@dbms-cp/saga-core';

export function buildSteps({ clients, order, captureBeforeAssign = false }) {
  const ctx = { amountMinor: null };
  const reserve = {
    name: 'RESERVE_STOCK', kind: 'compensable', state: 'STOCK_RESERVED',
    run: async () => {
      const r = await clients.menu.reserve(order.orderId, order.items);
      ctx.amountMinor = r.totalMinor;
      return r;
    },
    compensate: () => clients.menu.release(order.orderId),
  };
  const authorize = {
    name: 'AUTHORIZE_PAYMENT', kind: 'compensable', state: 'PAYMENT_AUTHORIZED',
    run: () => clients.payment.authorize(order.orderId, order.customerId, ctx.amountMinor, order.cardToken),
    compensate: async () => {
      try {
        await clients.payment.void(order.orderId);
      } catch (err) {
        if (err.code !== 'CONFLICT') throw err;
        await clients.payment.refund(order.orderId); // already captured: refund instead
      }
    },
  };
  const assign = {
    name: 'ASSIGN_DRIVER', kind: 'compensable', state: 'DRIVER_ASSIGNED',
    run: () => clients.dispatch.assign(order.orderId, order.pickup),
    compensate: () => clients.dispatch.release(order.orderId),
  };
  const capture = {
    name: 'CAPTURE_PAYMENT', kind: 'pivot', state: 'PAYMENT_CAPTURED',
    run: () => clients.payment.capture(order.orderId),
  };
  const confirm = {
    name: 'CONFIRM_ORDER', kind: 'retryable', state: 'CONFIRMED',
    run: async () => ({ confirmed: true }),
  };
  const steps = order.paymentMethod === 'cod' || order.cardToken === 'cod' ? [reserve, assign, confirm] : captureBeforeAssign
    ? [reserve, authorize, capture, assign, confirm]
    : [reserve, authorize, assign, capture, confirm];
  return { steps, ctx };
}

export function createOrderSaga({ repo, clients, logger = () => {}, log = null }) {
  const orchestrator = createOrchestrator({ store: repo, logger });

  async function execute(order, { captureBeforeAssign = false } = {}) {
    const { steps, ctx } = buildSteps({ clients, order, captureBeforeAssign });
    const result = await orchestrator.run(order.orderId, steps, {});
    if (result.outcome === 'COMPLETED') {
      await repo.setOrderStatus(order.orderId, 'CONFIRMED', null, ctx.amountMinor);
    } else if (result.outcome === 'CANCELLED') {
      log?.warn('order.cancelled', { orderId: order.orderId, step: result.failureStep, code: result.failureCode, undone: result.undone });
      await repo.setOrderStatus(order.orderId, 'CANCELLED', result.failureCode, ctx.amountMinor);
    } else {
      await repo.setOrderStatus(order.orderId, 'PENDING', `STUCK:${result.stuckAt}`, ctx.amountMinor);
    }
    return result;
  }

  async function resumeActive({ captureBeforeAssign = false, ordersById } = {}) {
    const active = await repo.listActiveSagas();
    const resumed = [];
    for (const { orderId } of active) {
      const row = await ordersById(orderId);
      const order = {
        orderId, customerId: row.customer_id, restaurantId: row.restaurant_id,
        items: row.items, cardToken: row.card_token, pickup: row.pickup,
      };
      const { steps, ctx } = buildSteps({ clients, order, captureBeforeAssign });
      // Recover the reservation total even when RESERVE_STOCK was already logged OK.
      const savedSaga = await repo.getSaga(orderId);
      if (savedSaga?.state !== 'COMPENSATING' && savedSaga?.state !== 'CANCELLED') {
        const priced = await clients.menu.reserve(orderId, order.items);
        ctx.amountMinor = priced.totalMinor;
      }
      const result = await orchestrator.resume(orderId, steps, {});
      if (result.outcome === 'COMPLETED') await repo.setOrderStatus(orderId, 'CONFIRMED', null, ctx.amountMinor);
      else if (result.outcome === 'STUCK') await repo.setOrderStatus(orderId, 'PENDING', `STUCK:${result.stuckAt}`);
      else await repo.setOrderStatus(orderId, 'CANCELLED', result.failureCode || 'RESUMED');
      resumed.push({ orderId, outcome: result.outcome });
    }
    return resumed;
  }

  return { execute, resumeActive };
}
