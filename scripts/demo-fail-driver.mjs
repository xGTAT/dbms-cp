/**
 * Demo, saga case A: force driver assignment to fail for the NEXT order,
 * then place one. Watch: payment VOIDED, stock RELEASED, order CANCELLED.
 */
const ORDER = process.env.ORDER_URL || 'http://localhost:3000';
const DISPATCH = process.env.DISPATCH_URL || 'http://localhost:3003';
const PAYMENT = process.env.PAYMENT_URL || 'http://localhost:3002';
const MENU = process.env.MENU_URL || 'http://localhost:3001';

await fetch(`${DISPATCH}/debug/toggles`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ failAssign: 'NO_DRIVER' }),
});

const res = await fetch(`${ORDER}/orders`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    customerId: 'demo', restaurantId: 'rest_42',
    items: [{ itemId: 'item_margherita', qty: 1, modifiers: [{ group: 'Crust', optionId: 'thin' }] }],
    cardToken: 'tok_ok', pickup: { lat: 18.4636, lng: 73.8681 },
  }),
});
const { orderId } = await res.json();
console.log('order:', orderId);
await new Promise((r) => setTimeout(r, 2000));

const order = await (await fetch(`${ORDER}/orders/${orderId}`)).json();
console.log('order status:', order.status, '-', order.failure_reason);
const payment = await (await fetch(`${PAYMENT}/payments/${orderId}`)).json();
console.log('payment:', payment.status, '- ledger:', payment.ledger.map((l) => l.kind).join(' -> '));
const saga = await (await fetch(`${ORDER}/orders/${orderId}/saga`)).json();
console.log('saga log:');
for (const s of saga.steps) console.log(`  ${s.direction} ${s.step} ${s.status} (try ${s.attempt})`);
const stock = await (await fetch(`${MENU}/stock`)).json();
console.log('stock now:', stock.stock.map((s) => `${s._id}: reserved ${s.reserved}/${s.onHand}`).join(', '));
