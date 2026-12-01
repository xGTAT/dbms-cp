/**
 * Saga step definitions for the delivery order flow, wired over HTTP commands.
 *
 * Undo for AUTHORIZE_PAYMENT is void-OR-refund: if the payment was already
 * captured (the SAGA_CAPTURE_BEFORE_ASSIGN variant), a void is a CONFLICT and
 * the compensation falls back to a refund. That is the brief's original
 * "charge first" order demonstrated with the correct undo.
 */
import { createOrchestrator } from '@dbms-cp/saga-core';

// 5% GST on the food subtotal; the charged amount must match the checkout total.
const GST_RATE = 0.05;
const withGst = (n) => n + Math.round(n * GST_RATE);

export function buildSteps({ clients, order, captureBeforeAssign = false }) {
  const ctx = { amountMinor: null };
  const reserve = {
    name: 'RESERVE_STOCK', kind: 'compensable', state: 'STOCK_RESERVED',
    run: async () => {
      const r = await clients.menu.reserve(order.orderId, order.items);
      ctx.amountMinor = withGst(r.totalMinor);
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
    // Claim the saga for this process: a restarted or second orchestrator
    // must not double-run it (steps are idempotent, but the lease avoids the
    // duplicate work entirely).
    if (repo.withSagaLock) {
      const outcome = await repo.withSagaLock(order.orderId, () => runOrder(order, { captureBeforeAssign }));
      return outcome?.skipped ? { orderId: order.orderId, outcome: 'LOCKED_ELSEWHERE', undone: [] } : outcome;
    }
    return runOrder(order, { captureBeforeAssign });
  }

  async function runOrder(order, { captureBeforeAssign = false } = {}) {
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
      // A second orchestrator process must not double-run a saga: claim it first.
      const outcome = repo.withSagaLock
        ? await repo.withSagaLock(orderId, () => resumeOne(orderId, { captureBeforeAssign, ordersById }))
        : await resumeOne(orderId, { captureBeforeAssign, ordersById });
      if (outcome?.skipped) { log?.warn('saga.locked_elsewhere', { orderId }); continue; }
      resumed.push({ orderId, outcome: outcome.outcome });
    }
    return resumed;
  }

  async function resumeOne(orderId, { captureBeforeAssign, ordersById }) {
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
      ctx.amountMinor = withGst(priced.totalMinor);
    }
    const result = await orchestrator.resume(orderId, steps, {});
    if (result.outcome === 'COMPLETED') await repo.setOrderStatus(orderId, 'CONFIRMED', null, ctx.amountMinor);
    else if (result.outcome === 'STUCK') await repo.setOrderStatus(orderId, 'PENDING', `STUCK:${result.stuckAt}`);
    else await repo.setOrderStatus(orderId, 'CANCELLED', result.failureCode || 'RESUMED');
    return result;
  }

  /**
   * Cancellation AFTER the saga completed (order CONFIRMED). The saga itself
   * is finished, so the unwind runs explicitly, in reverse order of the
   * original steps: release the driver, put the reserved stock back (only
   * when the kitchen has not consumed it yet) and void-or-refund the mock
   * payment. Every step is idempotent and written to the saga step log as
   * CANCEL_* UNDO entries, so a crash mid-cancel is recovered by calling
   * cancel again. A step that exhausts its attempts flips the reason to
   * MANUAL_REVIEW:<step> instead of silently giving up.
   */
  async function cancel(orderId, { reason = 'CUSTOMER_CANCELLED', restock = true } = {}) {
    const order = await repo.getOrder(orderId);
    if (order.status !== 'CONFIRMED') {
      throw Object.assign(new Error('Only confirmed orders can be cancelled.'), { code: 'NOT_CANCELLABLE', status: 409 });
    }
    const steps = [
      ['CANCEL_RELEASE_DRIVER', () => clients.dispatch.release(orderId)],
      ...(restock ? [['CANCEL_RELEASE_STOCK', () => clients.menu.release(orderId)]] : []),
      ...(order.card_token && order.card_token !== 'cod'
        ? [['CANCEL_REFUND_PAYMENT', async () => {
            try { await clients.payment.void(orderId); }
            catch (err) { if (err.code !== 'CONFLICT') throw err; await clients.payment.refund(orderId); }
          }]]
        : []),
    ];
    const undone = [];
    for (const [name, fn] of steps) {
      let attempt = 0;
      for (;;) {
        attempt += 1;
        await repo.logStep(orderId, name, 'UNDO', 'SENT', attempt);
        try {
          await fn();
          await repo.logStep(orderId, name, 'UNDO', 'OK', attempt);
          undone.push(name);
          break;
        } catch {
          await repo.logStep(orderId, name, 'UNDO', 'FAILED', attempt);
          if (attempt >= 3) {
            await repo.setOrderStatus(orderId, 'CANCELLED', `${reason}:MANUAL_REVIEW:${name}`);
            return { orderId, cancelled: true, manualReview: name, undone };
          }
          await new Promise((r) => setTimeout(r, attempt * 500));
        }
      }
    }
    await repo.setOrderStatus(orderId, 'CANCELLED', reason);
    return { orderId, cancelled: true, undone };
  }

  return { execute, resumeActive, cancel };
}
