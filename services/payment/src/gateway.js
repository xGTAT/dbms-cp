/**
 * Deterministic mock payment gateway. No card data is ever stored; the
 * caller passes a gateway token. Test tokens:
 *   tok_ok        -> always approves
 *   tok_decline   -> always declines (PAYMENT_DECLINED)
 *   tok_flaky     -> throws a transport error (for retry tests)
 * Any amount above 500000 minor (Rs 5,000) is declined as LIMIT_EXCEEDED.
 */
export function createMockGateway({ chargeLimitMinor = 500_000 } = {}) {
  let counter = 0;
  function decide(cardToken, amountMinor) {
    if (cardToken === 'tok_flaky') {
      const err = new Error('gateway transport error');
      err.transient = true;
      throw err;
    }
    if (cardToken === 'tok_decline') return { approved: false, code: 'PAYMENT_DECLINED' };
    if (amountMinor > chargeLimitMinor) return { approved: false, code: 'LIMIT_EXCEEDED' };
    counter += 1;
    return { approved: true, gatewayRef: `mock_${Date.now()}_${counter}` };
  }
  return { decide };
}
