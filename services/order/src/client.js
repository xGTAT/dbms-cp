/** Minimal service-to-service command client with idempotency keys. */
import { ApiError } from './errors.js';

export function createClients({ menuUrl, paymentUrl, dispatchUrl, fetchImpl = fetch }) {
  async function command(base, path, body, idempotencyKey) {
    const res = await fetchImpl(`${base}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-service-token': process.env.SERVICE_TOKEN || '',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(7000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(res.status, data.error || 'UPSTREAM_ERROR', data.message || `${base}${path} -> ${res.status}`);
    }
    return data;
  }
  return {
    menu: {
      reserve: (orderId, lines) => command(menuUrl, '/commands/reserve', { orderId, lines }, `${orderId}:RESERVE_STOCK:DO`),
      release: (orderId) => command(menuUrl, '/commands/release', { orderId }, `${orderId}:RESERVE_STOCK:UNDO`),
    },
    payment: {
      authorize: (orderId, customerId, amountMinor, cardToken) =>
        command(paymentUrl, '/commands/authorize', { orderId, customerId, amountMinor, cardToken }, `${orderId}:AUTHORIZE_PAYMENT:DO`),
      capture: (orderId) => command(paymentUrl, '/commands/capture', { orderId }, `${orderId}:CAPTURE_PAYMENT:DO`),
      void: (orderId) => command(paymentUrl, '/commands/void', { orderId }, `${orderId}:AUTHORIZE_PAYMENT:UNDO`),
      refund: (orderId) => command(paymentUrl, '/commands/refund', { orderId }, `${orderId}:CAPTURE_PAYMENT:UNDO`),
    },
    dispatch: {
      assign: (orderId, pickup) => command(dispatchUrl, '/commands/assign', { orderId, pickup }, `${orderId}:ASSIGN_DRIVER:DO`),
      release: (orderId) => command(dispatchUrl, '/commands/release', { orderId }, `${orderId}:ASSIGN_DRIVER:UNDO`),
    },
  };
}
