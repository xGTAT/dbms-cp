import { describe, it, expect } from 'vitest';
import { createOrchestrator, SagaOutcome, SagaStepError } from '../src/index.js';

function memoryStore() {
  const sagas = new Map();
  const logs = [];
  return {
    logs,
    async createSaga(orderId) {
      if (sagas.has(orderId)) throw new Error('duplicate saga');
      sagas.set(orderId, { state: 'STARTED', failureReason: null });
    },
    async getSaga(orderId) { return sagas.get(orderId) ?? null; },
    async setState(orderId, state, failureReason = null) {
      sagas.set(orderId, { state, failureReason });
    },
    async logStep(orderId, step, direction, status, attempt) {
      logs.push({ orderId, step, direction, status, attempt });
    },
    async listSteps(orderId) { return logs.filter((l) => l.orderId === orderId); },
  };
}

const noSleep = { sleeper: async () => {}, baseBackoffMs: 1 };

function deliverySteps(failures = {}) {
  const calls = [];
  const mk = (name, kind, state) => ({
    name, kind, state,
    run: async () => {
      calls.push(`do:${name}`);
      if (failures[name]?.do) throw new SagaStepError(failures[name].do, `${name} failed`, name);
      return name.toLowerCase();
    },
    compensate: kind === 'compensable' ? async () => {
      calls.push(`undo:${name}`);
      if (failures[name]?.undo) throw new Error(`${name} compensation failed`);
    } : undefined,
  });
  return {
    calls,
    steps: [
      mk('RESERVE_STOCK', 'compensable', 'STOCK_RESERVED'),
      mk('AUTHORIZE_PAYMENT', 'compensable', 'PAYMENT_AUTHORIZED'),
      mk('ASSIGN_DRIVER', 'compensable', 'DRIVER_ASSIGNED'),
      mk('CAPTURE_PAYMENT', 'pivot', 'PAYMENT_CAPTURED'),
      mk('CONFIRM_ORDER', 'retryable', 'CONFIRMED'),
    ],
  };
}

describe('saga-core', () => {
  it('completes the happy path and records every step', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep });
    const { steps, calls } = deliverySteps();
    const res = await orch.run('o1', steps);
    expect(res.outcome).toBe(SagaOutcome.COMPLETED);
    expect(calls).toEqual([
      'do:RESERVE_STOCK', 'do:AUTHORIZE_PAYMENT', 'do:ASSIGN_DRIVER',
      'do:CAPTURE_PAYMENT', 'do:CONFIRM_ORDER',
    ]);
    expect((await store.getSaga('o1')).state).toBe('COMPLETED');
    expect(store.logs.filter((l) => l.status === 'OK')).toHaveLength(5);
  });

  it('case A: driver failure voids payment and releases stock in reverse order', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep });
    const { steps, calls } = deliverySteps({ ASSIGN_DRIVER: { do: 'NO_DRIVER' } });
    const res = await orch.run('o2', steps);
    expect(res.outcome).toBe(SagaOutcome.CANCELLED);
    expect(res.failureCode).toBe('NO_DRIVER');
    expect(calls).toEqual([
      'do:RESERVE_STOCK', 'do:AUTHORIZE_PAYMENT', 'do:ASSIGN_DRIVER',
      'undo:AUTHORIZE_PAYMENT', 'undo:RESERVE_STOCK',
    ]);
    expect(res.undone).toEqual(['AUTHORIZE_PAYMENT', 'RESERVE_STOCK']);
    expect((await store.getSaga('o2'))).toEqual({ state: 'CANCELLED', failureReason: 'NO_DRIVER' });
  });

  it('case B: payment decline only releases stock', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep });
    const { steps, calls } = deliverySteps({ AUTHORIZE_PAYMENT: { do: 'PAYMENT_DECLINED' } });
    const res = await orch.run('o3', steps);
    expect(res.outcome).toBe(SagaOutcome.CANCELLED);
    expect(calls).toEqual(['do:RESERVE_STOCK', 'do:AUTHORIZE_PAYMENT', 'undo:RESERVE_STOCK']);
  });

  it('case C: out of stock cancels with nothing to undo', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep });
    const { steps, calls } = deliverySteps({ RESERVE_STOCK: { do: 'OUT_OF_STOCK' } });
    const res = await orch.run('o4', steps);
    expect(res.outcome).toBe(SagaOutcome.CANCELLED);
    expect(calls).toEqual(['do:RESERVE_STOCK']);
    expect(res.undone).toEqual([]);
  });

  it('case D: a failing compensation is retried then left STUCK for review', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep, maxCompensationAttempts: 3 });
    const { steps, calls } = deliverySteps({
      ASSIGN_DRIVER: { do: 'NO_DRIVER' },
      AUTHORIZE_PAYMENT: { undo: true },
    });
    const res = await orch.run('o5', steps);
    expect(res.outcome).toBe(SagaOutcome.STUCK);
    expect(res.stuckAt).toBe('AUTHORIZE_PAYMENT');
    // 3 compensation attempts, stock release never attempted after stuck
    expect(calls.filter((c) => c === 'undo:AUTHORIZE_PAYMENT')).toHaveLength(3);
    expect(calls).not.toContain('undo:RESERVE_STOCK');
    expect((await store.getSaga('o5')).state).toBe('COMPENSATING');
    const failedUndos = store.logs.filter((l) => l.direction === 'UNDO' && l.status === 'FAILED');
    expect(failedUndos).toHaveLength(3);
  });

  it('case D2: a transiently failing compensation succeeds on retry', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep });
    const { steps, calls } = deliverySteps({ ASSIGN_DRIVER: { do: 'NO_DRIVER' } });
    let auths = 0;
    steps[1].compensate = async () => {
      auths += 1;
      calls.push('undo:AUTHORIZE_PAYMENT');
      if (auths < 2) throw new Error('mysql down');
    };
    const res = await orch.run('o6', steps);
    expect(res.outcome).toBe(SagaOutcome.CANCELLED);
    expect(auths).toBe(2);
  });

  it('case E: resume re-runs only the steps that never logged OK', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep });
    // Simulate a crash: stock + payment done and logged, then the process died.
    await store.createSaga('o7');
    await store.setState('o7', 'PAYMENT_AUTHORIZED');
    await store.logStep('o7', 'RESERVE_STOCK', 'DO', 'OK', 1);
    await store.logStep('o7', 'AUTHORIZE_PAYMENT', 'DO', 'OK', 1);
    const { steps, calls } = deliverySteps();
    const res = await orch.resume('o7', steps);
    expect(res.outcome).toBe(SagaOutcome.COMPLETED);
    expect(calls).toEqual(['do:ASSIGN_DRIVER', 'do:CAPTURE_PAYMENT', 'do:CONFIRM_ORDER']);
  });

  it('case E2: resume of a COMPENSATING saga finishes the compensations', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep });
    await store.createSaga('o8');
    await store.setState('o8', 'COMPENSATING', 'NO_DRIVER');
    await store.logStep('o8', 'RESERVE_STOCK', 'DO', 'OK', 1);
    await store.logStep('o8', 'AUTHORIZE_PAYMENT', 'DO', 'OK', 1);
    const { steps, calls } = deliverySteps();
    const res = await orch.resume('o8', steps);
    expect(res.outcome).toBe(SagaOutcome.CANCELLED);
    expect(calls).toEqual(['undo:AUTHORIZE_PAYMENT', 'undo:RESERVE_STOCK']);
  });

  it('retryable step retries until it succeeds', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep });
    const { steps, calls } = deliverySteps();
    let confirms = 0;
    steps[4].run = async () => {
      confirms += 1;
      calls.push('do:CONFIRM_ORDER');
      if (confirms < 3) throw new Error('flaky db write');
    };
    const res = await orch.run('o9', steps);
    expect(res.outcome).toBe(SagaOutcome.COMPLETED);
    expect(confirms).toBe(3);
  });

  it('pivot failure compensates everything before it', async () => {
    const store = memoryStore();
    const orch = createOrchestrator({ store, ...noSleep });
    const { steps, calls } = deliverySteps({ CAPTURE_PAYMENT: { do: 'GATEWAY_DOWN' } });
    const res = await orch.run('o10', steps);
    expect(res.outcome).toBe(SagaOutcome.CANCELLED);
    expect(calls).toEqual([
      'do:RESERVE_STOCK', 'do:AUTHORIZE_PAYMENT', 'do:ASSIGN_DRIVER', 'do:CAPTURE_PAYMENT',
      'undo:ASSIGN_DRIVER', 'undo:AUTHORIZE_PAYMENT', 'undo:RESERVE_STOCK',
    ]);
  });
});
