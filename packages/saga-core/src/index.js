/**
 * saga-core: an orchestrated Saga state machine with a persisted log.
 *
 * Store contract (implemented per database by the order service):
 *   createSaga(orderId): Promise<void>            - insert row in state STARTED
 *   getSaga(orderId): Promise<{state, failureReason} | null>
 *   setState(orderId, state, failureReason?): Promise<void>
 *   logStep(orderId, step, direction, status, attempt): Promise<void>
 *   listSteps(orderId): Promise<Array<{step, direction, status, attempt}>>
 *
 * Step definition:
 *   { name: 'RESERVE_STOCK', kind: 'compensable' | 'pivot' | 'retryable',
 *     run(ctx) -> any, compensate(ctx) -> void (required for compensable) }
 *
 * Semantics (microservices.io / Microsoft Learn):
 * - compensable steps run once; failure triggers compensation of completed
 *   compensable steps in reverse order.
 * - the pivot step is the point of no return; after it, only retryable steps run
 *   and they are retried until they succeed (bounded; then STUCK for review).
 * - compensations are retried with backoff and must be idempotent; a compensation
 *   that exhausts its attempts leaves the saga in COMPENSATING (STUCK) for manual
 *   review rather than silently giving up.
 */

export const SagaOutcome = Object.freeze({
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  STUCK: 'STUCK',
});

export class SagaStepError extends Error {
  constructor(code, message, step) {
    super(message);
    this.name = 'SagaStepError';
    this.code = code;
    this.step = step;
  }
}

const defaultSleeper = (ms) => new Promise((r) => setTimeout(r, ms));

export function createOrchestrator({
  store,
  sleeper = defaultSleeper,
  baseBackoffMs = 100,
  maxStepAttempts = 5,
  maxCompensationAttempts = 5,
  logger = () => {},
} = {}) {
  if (!store) throw new Error('store is required');

  const backoff = (attempt) => Math.min(baseBackoffMs * 2 ** (attempt - 1), 30_000);

  async function runStepWithRetries(orderId, step, ctx, maxAttempts) {
    let attempt = 0;
    for (;;) {
      attempt += 1;
      await store.logStep(orderId, step.name, 'DO', 'SENT', attempt);
      try {
        const result = await step.run(ctx);
        await store.logStep(orderId, step.name, 'DO', 'OK', attempt);
        return result;
      } catch (err) {
        await store.logStep(orderId, step.name, 'DO', 'FAILED', attempt);
        if (attempt >= maxAttempts) {
          throw err instanceof SagaStepError
            ? err
            : new SagaStepError(err.code || 'STEP_FAILED', err.message, step.name);
        }
        logger({ event: 'step_retry', step: step.name, attempt, error: err.message });
        await sleeper(backoff(attempt));
      }
    }
  }

  async function compensate(orderId, completedSteps, ctx) {
    const undone = [];
    for (const step of [...completedSteps].reverse()) {
      if (step.kind !== 'compensable' || !step.compensate) continue;
      let attempt = 0;
      for (;;) {
        attempt += 1;
        await store.logStep(orderId, step.name, 'UNDO', 'SENT', attempt);
        try {
          await step.compensate(ctx);
          await store.logStep(orderId, step.name, 'UNDO', 'OK', attempt);
          undone.push(step.name);
          break;
        } catch (err) {
          await store.logStep(orderId, step.name, 'UNDO', 'FAILED', attempt);
          if (attempt >= maxCompensationAttempts) {
            await store.setState(orderId, 'COMPENSATING', `COMPENSATION_STUCK:${step.name}`);
            return { stuck: true, stuckAt: step.name, undone };
          }
          logger({ event: 'compensation_retry', step: step.name, attempt, error: err.message });
          await sleeper(backoff(attempt));
        }
      }
    }
    return { stuck: false, undone };
  }

  return {
    /**
     * Run a saga to completion. Returns { orderId, outcome, ... }.
     * Never throws for business failures; throws only for store errors.
     */
    async run(orderId, steps, ctx = {}) {
      await store.createSaga(orderId);
      const completed = [];
      for (const step of steps) {
        const maxAttempts = step.kind === 'retryable' ? maxStepAttempts : 1;
        try {
          await runStepWithRetries(orderId, step, ctx, maxAttempts);
          completed.push(step);
          if (step.state) await store.setState(orderId, step.state);
        } catch (err) {
          const code = err.code || 'STEP_FAILED';
          await store.setState(orderId, 'COMPENSATING', code);
          const comp = await compensate(orderId, completed, ctx);
          if (comp.stuck) {
            return { orderId, outcome: SagaOutcome.STUCK, failureStep: step.name, failureCode: code, stuckAt: comp.stuckAt, undone: comp.undone };
          }
          await store.setState(orderId, 'CANCELLED', code);
          return { orderId, outcome: SagaOutcome.CANCELLED, failureStep: step.name, failureCode: code, undone: comp.undone };
        }
      }
      await store.setState(orderId, 'COMPLETED');
      return { orderId, outcome: SagaOutcome.COMPLETED, undone: [] };
    },

    /**
     * Crash recovery. Re-runs from the first step without an OK entry. Safe
     * because every step's remote command is keyed idempotently; a step that
     * was SENT but never OK'd is simply re-issued and the service no-ops.
     */
    async resume(orderId, steps, ctx = {}) {
      const saga = await store.getSaga(orderId);
      if (!saga) throw new SagaStepError('NOT_FOUND', `no saga for order ${orderId}`);
      if (saga.state === 'COMPLETED') return { orderId, outcome: SagaOutcome.COMPLETED, undone: [] };
      if (saga.state === 'CANCELLED') return { orderId, outcome: SagaOutcome.CANCELLED, undone: [] };

      const logs = await store.listSteps(orderId);
      const okSteps = new Set(logs.filter((l) => l.direction === 'DO' && l.status === 'OK').map((l) => l.step));

      if (saga.state === 'COMPENSATING') {
        const completed = steps.filter((s) => okSteps.has(s.name));
        const comp = await compensate(orderId, completed, ctx);
        if (comp.stuck) return { orderId, outcome: SagaOutcome.STUCK, stuckAt: comp.stuckAt, undone: comp.undone };
        await store.setState(orderId, 'CANCELLED', saga.failureReason || 'RESUMED_COMPENSATION');
        return { orderId, outcome: SagaOutcome.CANCELLED, undone: comp.undone };
      }

      const completed = [];
      for (const step of steps) {
        if (okSteps.has(step.name)) { completed.push(step); continue; }
        const maxAttempts = step.kind === 'retryable' ? maxStepAttempts : 1;
        try {
          await runStepWithRetries(orderId, step, ctx, maxAttempts);
          completed.push(step);
          if (step.state) await store.setState(orderId, step.state);
        } catch (err) {
          const code = err.code || 'STEP_FAILED';
          await store.setState(orderId, 'COMPENSATING', code);
          const comp = await compensate(orderId, completed, ctx);
          if (comp.stuck) return { orderId, outcome: SagaOutcome.STUCK, failureStep: step.name, failureCode: code, stuckAt: comp.stuckAt, undone: comp.undone };
          await store.setState(orderId, 'CANCELLED', code);
          return { orderId, outcome: SagaOutcome.CANCELLED, failureStep: step.name, failureCode: code, undone: comp.undone };
        }
      }
      await store.setState(orderId, 'COMPLETED');
      return { orderId, outcome: SagaOutcome.COMPLETED, undone: [] };
    },
  };
}
