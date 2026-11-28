/**
 * End-to-end walk against a running stack (http://localhost:3000).
 * Exercises: register/login, menu, order -> saga confirm, roles + operator
 * login, role gates, admin endpoints, customer cancel -> saga compensation
 * -> payment reversal. Usage: node scripts/e2e-walk.mjs [baseUrl]
 */
const base = process.argv[2] || 'http://localhost:3000';
let cookie = '';
let failures = 0;

async function api(path, { method = 'GET', body, token, headers = {} } = {}) {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = r.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const d = await r.json().catch(() => ({}));
  return { status: r.status, d };
}
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' - ' + extra : ''}`);
  if (!cond) failures++;
}

const email = `walk-${Date.now()}@example.com`;
const pw = 'walkthrough-password';

let r = await api('/api/auth/register', { method: 'POST', body: { name: 'Walk Tester', email, password: pw } });
check('register', r.status === 200 || r.status === 201);

r = await api('/api/menu');
const menu = r.d.items || r.d.menu || [];
check('menu serves 11 seeded items', menu.length === 11, `got ${menu.length}`);

const address = { line: '12 Walk Street, Pune', phone: '+919000000000', note: 'e2e walk', lat: 18.47, lng: 73.87 };
await api('/api/me/address', { method: 'PUT', body: address });

const item = menu.find((i) => i.type === 'pizza') || menu[0];
const lines = [{ itemId: item._id, qty: 1, modifiers: item.modifierGroups?.length ? [{ group: item.modifierGroups[0].name, optionId: item.modifierGroups[0].options[0].id }] : [] }];
r = await api('/api/orders', { method: 'POST', headers: { 'Idempotency-Key': `walk-${Date.now()}-key` }, body: { items: lines, address, payment: 'mock' } });
const orderId = r.d.orderId;
check('place order (mock card)', r.status === 202 && !!orderId, `status ${r.status} ${JSON.stringify(r.d).slice(0, 120)}`);

await new Promise((s) => setTimeout(s, 4000));
r = await api(`/api/orders/${orderId}`);
check('saga confirmed the order', ['CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(r.d.stage), `stage=${r.d.stage}`);
check('payment shows hold/capture', !!r.d.payment && ['AUTHORIZED', 'CAPTURED', 'HELD', 'DUE'].includes(r.d.payment.status), `status=${r.d.payment?.status}`);

// Roles: each operator logs in with their PIN.
const ops = {};
for (const [name, pin, role] of [['asha', process.env.SEED_ADMIN_PIN || '4170', 'admin'], ['rohan', process.env.SEED_KITCHEN_PIN || '2256', 'kitchen'], ['vikas', process.env.SEED_DRIVER_PIN || '8873', 'driver']]) {
  const lr = await api('/api/operator/login', { method: 'POST', body: { name, pin } });
  check(`operator login: ${name} (${role})`, lr.status === 200 && lr.d.role === role);
  ops[role] = lr.d.token;
}

r = await api('/api/operator/orders', { token: ops.admin });
check('operator order board', r.status === 200 && Array.isArray(r.d.orders));

// Role gates: a driver cannot start preparing; a kitchen cannot take stock admin actions.
r = await api(`/api/operator/orders/${orderId}/advance`, { method: 'POST', token: ops.driver, body: { stage: 'PREPARING' } });
check('driver blocked from kitchen stage', r.status === 403);
r = await api('/api/admin/stock', { token: ops.kitchen });
check('kitchen blocked from admin view', r.status === 403);

// Admin endpoints.
r = await api('/api/admin/stock', { token: ops.admin });
check('admin: stock list', r.status === 200);
r = await api('/api/admin/drivers', { token: ops.admin });
check('admin: driver list includes seeded drivers', r.status === 200 && (r.d.drivers || r.d).length >= 3);
r = await api('/api/admin/payments', { token: ops.admin });
check('admin: payment ledger', r.status === 200);
r = await api('/api/admin/sagas', { token: ops.admin });
check('admin: saga monitor', r.status === 200 && (r.d.sagas || []).length >= 1);

// Customer cancel -> saga compensation -> payment reversal.
r = await api(`/api/orders/${orderId}/cancel`, { method: 'POST', body: { reason: 'walk test' } });
check('customer cancel accepted', r.status === 200);
await new Promise((s) => setTimeout(s, 4000));
r = await api(`/api/orders/${orderId}`);
check('order is cancelled', r.d.stage === 'CANCELLED' || r.d.status === 'CANCELLED', `stage=${r.d.stage}`);
const kinds = (r.d.payment?.ledger || []).map((l) => l.kind);
check('payment reversed (VOID or REFUND in ledger)', kinds.includes('VOID') || kinds.includes('REFUND') || ['VOIDED', 'REFUNDED', 'NOT_CHARGED'].includes(r.d.payment?.status), `ledger=${kinds.join(',') || r.d.payment?.status}`);

// Password reset round-trip.
r = await api('/api/auth/forgot', { method: 'POST', body: { email } });
check('forgot password issues token', r.status === 200 && !!r.d.devResetToken);
if (r.d.devResetToken) {
  const r2 = await api('/api/auth/reset', { method: 'POST', body: { token: r.d.devResetToken, password: pw + '-new' } });
  check('password reset', r2.status === 200);
  const r3 = await api('/api/auth/login', { method: 'POST', body: { email, password: pw + '-new' } });
  check('login with new password', r3.status === 200);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
