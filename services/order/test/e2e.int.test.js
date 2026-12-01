/**
 * End-to-end: four real Fastify services (order, menu, payment, dispatch)
 * talking over real HTTP on ephemeral ports. Databases are the in-memory
 * stand-ins; engine-real coverage is in services/menu/test/menu.int.test.js
 * (real MongoDB) and the compose setup (real MySQL/Postgres).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp as buildMenu } from '../../menu/src/app.js';
import { makeMemoryRepo as makeMenuRepo } from '../../menu/src/repo.memory.js';
import { menuItems, stockLevels, RESTAURANT_ID } from '../../menu/src/seed-data.js';
import { buildApp as buildPayment } from '../../payment/src/app.js';
import { makeMemoryRepo as makePaymentRepo } from '../../payment/src/repo.memory.js';
import { createMockGateway } from '../../payment/src/gateway.js';
import { buildApp as buildDispatch } from '../../dispatch/src/app.js';
import { makeMemoryRepo as makeDispatchRepo } from '../../dispatch/src/repo.memory.js';
import { createRealtime } from '../../dispatch/src/realtime.js';
import { buildApp as buildOrder } from '../src/app.js';
import { makeOrderMemoryRepo } from '../src/repo.memory.js';
import { createClients } from '../src/client.js';
import { createOrderSaga } from '../src/orchestrator.js';

const PICKUP = { lat: 18.4636, lng: 73.8681 };
const servers = {};
const repos = {};
let orderBase;
let dispatchBase;
const DRIVERS = [{ name: 'Aarav', lat: 18.4640, lng: 73.8685 }];

async function start(name, app) {
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address();
  servers[name] = app;
  return `http://127.0.0.1:${port}`;
}

function makeOrderApp(captureBeforeAssign) {
  repos.order = makeOrderMemoryRepo();
  const clients = createClients({
    menuUrl: servers.menuUrl, paymentUrl: servers.paymentUrl, dispatchUrl: servers.dispatchUrl,
  });
  const saga = createOrderSaga({ repo: repos.order, clients });
  return buildOrder({ repo: repos.order, saga, captureBeforeAssign });
}

beforeAll(async () => {
  repos.menu = makeMenuRepo();
  await repos.menu.seed({ menuItems, stockLevels });
  servers.menuUrl = await start('menu', buildMenu({ repo: repos.menu, devToggles: true }));

  repos.payment = makePaymentRepo({ gateway: createMockGateway() });
  servers.paymentUrl = await start('payment', buildPayment({ repo: repos.payment, devToggles: true }));

  repos.dispatch = makeDispatchRepo();
  await repos.dispatch.seedDrivers(DRIVERS);
  servers.dispatchUrl = await start('dispatch', buildDispatch({
    repo: repos.dispatch, realtime: createRealtime({ REALTIME_MODE: 'local' }), devToggles: true,
  }));
  dispatchBase = servers.dispatchUrl;

  orderBase = await start('order', makeOrderApp(false));
});

afterAll(async () => {
  for (const app of Object.values(servers)) if (app.close) await app.close();
});

async function placeOrder(over = {}) {
  const res = await fetch(`${orderBase}/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      customerId: 'c9', restaurantId: RESTAURANT_ID,
      items: [{ itemId: 'item_margherita', qty: 1, modifiers: [{ group: 'Crust', optionId: 'thin' }] }],
      cardToken: 'tok_ok', pickup: PICKUP, dropoff: { lat: 18.47, lng: 73.87 },
      ...over,
    }),
  });
  expect(res.status).toBe(202);
  return (await res.json()).orderId;
}

async function waitStatus(orderId, wanted, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await fetch(`${orderBase}/orders/${orderId}`);
    const order = await res.json();
    if (order.status === wanted) return order;
    if (Date.now() > deadline) throw new Error(`order ${orderId} stuck at ${order.status}, wanted ${wanted}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('end-to-end saga over HTTP', () => {
  it('happy path: order CONFIRMED, payment CAPTURED, stock reserved, driver BUSY', async () => {
    const orderId = await placeOrder();
    const order = await waitStatus(orderId, 'CONFIRMED');
    expect(order.amount_minor).toBe(31395);

    const payment = await (await fetch(`${servers.paymentUrl}/payments/${orderId}`)).json();
    expect(payment.status).toBe('CAPTURED');
    expect(payment.ledger.map((l) => l.kind)).toEqual(['AUTH', 'CAPTURE']);

    const stock = await (await fetch(`${servers.menuUrl}/stock`)).json();
    expect(stock.stock.find((s) => s._id.endsWith('pizza_base')).reserved).toBe(1);

    const assignment = await (await fetch(`${dispatchBase}/assignments/${orderId}`)).json();
    expect(assignment.status).toBe('ASSIGNED');

    const saga = await (await fetch(`${orderBase}/orders/${orderId}/saga`)).json();
    expect(saga.saga.state).toBe('COMPLETED');
    const okSteps = saga.steps.filter((s) => s.status === 'OK' && s.direction === 'DO').map((s) => s.step);
    expect(okSteps).toEqual(['RESERVE_STOCK', 'AUTHORIZE_PAYMENT', 'ASSIGN_DRIVER', 'CAPTURE_PAYMENT', 'CONFIRM_ORDER']);
  });

  it('case A: no driver -> order CANCELLED, payment VOIDED, stock RELEASED', async () => {
    // reset to exactly one driver and use him up
    await repos.dispatch.seedDrivers(DRIVERS);
    await repos.dispatch.assignDriver({ orderId: 'blocker', pickup: PICKUP });

    const orderId = await placeOrder();
    const order = await waitStatus(orderId, 'CANCELLED');
    expect(order.failure_reason).toBe('NO_DRIVER');

    const payment = await (await fetch(`${servers.paymentUrl}/payments/${orderId}`)).json();
    expect(payment.status).toBe('VOIDED');
    expect(payment.ledger.map((l) => l.kind)).toEqual(['AUTH', 'VOID']);

    const stock = await (await fetch(`${servers.menuUrl}/stock`)).json();
    expect(stock.stock.find((s) => s._id.endsWith('pizza_base')).reserved).toBe(1); // only happy-path order remains

    const saga = await (await fetch(`${orderBase}/orders/${orderId}/saga`)).json();
    const undos = saga.steps.filter((s) => s.direction === 'UNDO' && s.status === 'OK').map((s) => s.step);
    expect(undos).toEqual(['AUTHORIZE_PAYMENT', 'RESERVE_STOCK']);
  });

  it('case B: declined card -> CANCELLED, stock released, no payment row', async () => {
    const orderId = await placeOrder({ cardToken: 'tok_decline' });
    const order = await waitStatus(orderId, 'CANCELLED');
    expect(order.failure_reason).toBe('PAYMENT_DECLINED');
    const res = await fetch(`${servers.paymentUrl}/payments/${orderId}`);
    expect(res.status).toBe(404);
  });

  it('case C: out of stock -> CANCELLED before payment exists', async () => {
    const orderId = await placeOrder({
      items: [{ itemId: 'item_margherita', qty: 99, modifiers: [{ group: 'Crust', optionId: 'thin' }] }],
    });
    const order = await waitStatus(orderId, 'CANCELLED');
    expect(order.failure_reason).toBe('OUT_OF_STOCK');
    const res = await fetch(`${servers.paymentUrl}/payments/${orderId}`);
    expect(res.status).toBe(404);
  });

  it('variant: capture-before-assign compensates with REFUND instead of VOID', async () => {
    const base2 = await start('order2', makeOrderApp(true));
    // still no free driver (Aarav busy with "blocker")
    const res = await fetch(`${base2}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId: 'c9', restaurantId: RESTAURANT_ID,
        items: [{ itemId: 'item_margherita', qty: 1, modifiers: [{ group: 'Crust', optionId: 'thin' }] }],
        cardToken: 'tok_ok', pickup: PICKUP,
      }),
    });
    const { orderId } = await res.json();
    const deadline = Date.now() + 5000;
    let order;
    for (;;) {
      order = await (await fetch(`${base2}/orders/${orderId}`)).json();
      if (order.status === 'CANCELLED') break;
      if (Date.now() > deadline) throw new Error(`variant order stuck at ${order.status}`);
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(order.failure_reason).toBe('NO_DRIVER');
    const payment = await (await fetch(`${servers.paymentUrl}/payments/${orderId}`)).json();
    expect(payment.status).toBe('REFUNDED');
    expect(payment.ledger.map((l) => l.kind)).toEqual(['AUTH', 'CAPTURE', 'REFUND']);
  });
});
