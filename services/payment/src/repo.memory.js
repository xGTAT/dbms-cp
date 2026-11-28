/** In-memory stand-in with the same contract and transition rules as repo.mysql.js. */
import { conflict, notFound, declinedErr } from './errors.js';

export function makeMemoryRepo({ gateway }) {
  const payments = new Map(); // orderId -> row
  const ledger = [];          // append-only
  const processed = new Set();
  let seq = 0;

  async function getPayment(orderId) {
    const p = payments.get(orderId);
    if (!p) throw notFound(`no payment for order ${orderId}`);
    return { ...p, ledger: ledger.filter((l) => l.payment_id === p.payment_id) };
  }

  async function authorize({ orderId, customerId, amountMinor, currency = 'INR', cardToken }) {
    const existing = payments.get(orderId);
    if (existing) return { ...existing, replayed: true };
    const verdict = gateway.decide(cardToken, amountMinor);
    if (!verdict.approved) throw declinedErr(verdict.code);
    processed.add(`${orderId}:AUTHORIZE_PAYMENT:DO`);
    seq += 1;
    const row = { payment_id: seq, order_id: orderId, customer_id: customerId, amount_minor: amountMinor, currency, status: 'AUTHORIZED', gateway_ref: verdict.gatewayRef };
    payments.set(orderId, row);
    ledger.push({ payment_id: seq, kind: 'AUTH', amount_minor: amountMinor });
    return { ...row, replayed: false };
  }

  async function transition({ orderId, from, to, kind, stepKey }) {
    const p = payments.get(orderId);
    if (!p) throw notFound(`no payment for order ${orderId}`);
    if (p.status === to) return { ...p, replayed: true };
    if (p.status !== from) throw conflict(`cannot ${kind.toLowerCase()} a payment in status ${p.status}`);
    processed.add(`${orderId}:${stepKey}`);
    p.status = to;
    ledger.push({ payment_id: p.payment_id, kind, amount_minor: p.amount_minor });
    return { ...p, replayed: false };
  }

  const capture = ({ orderId }) => transition({ orderId, from: 'AUTHORIZED', to: 'CAPTURED', kind: 'CAPTURE', stepKey: 'CAPTURE_PAYMENT:DO' });
  const voidAuthorization = ({ orderId }) => transition({ orderId, from: 'AUTHORIZED', to: 'VOIDED', kind: 'VOID', stepKey: 'AUTHORIZE_PAYMENT:UNDO' });
  const refund = ({ orderId }) => transition({ orderId, from: 'CAPTURED', to: 'REFUNDED', kind: 'REFUND', stepKey: 'CAPTURE_PAYMENT:UNDO' });

  async function listPayments(limit = 100) {
    return [...payments.values()].slice(-limit).reverse()
      .map((p) => ({ ...p, ledger: ledger.filter((l) => l.payment_id === p.payment_id) }));
  }

  return {
    getPayment, authorize, capture, voidAuthorization, refund, listPayments,
    _dump: { payments, ledger, processed },
    close: async () => {},
  };
}
