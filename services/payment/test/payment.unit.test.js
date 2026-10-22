import { describe, it, expect, beforeEach } from 'vitest';
import { makeMemoryRepo } from '../src/repo.memory.js';
import { createMockGateway } from '../src/gateway.js';

let repo;
beforeEach(() => { repo = makeMemoryRepo({ gateway: createMockGateway() }); });

const auth = (over = {}) => repo.authorize({
  orderId: 'o1', customerId: 'c9', amountMinor: 59900, cardToken: 'tok_ok', ...over,
});

describe('payment repo', () => {
  it('authorizes and writes an AUTH ledger entry', async () => {
    const p = await auth();
    expect(p.status).toBe('AUTHORIZED');
    expect(p.gateway_ref).toMatch(/^mock_/);
    const full = await repo.getPayment('o1');
    expect(full.ledger).toEqual([expect.objectContaining({ kind: 'AUTH', amount_minor: 59900 })]);
  });

  it('is idempotent: a replayed authorize does not double-charge', async () => {
    await auth();
    const replay = await auth();
    expect(replay.replayed).toBe(true);
    const full = await repo.getPayment('o1');
    expect(full.ledger).toHaveLength(1);
  });

  it('declines tok_decline with PAYMENT_DECLINED and stores nothing', async () => {
    await expect(auth({ cardToken: 'tok_decline' })).rejects.toMatchObject({ code: 'PAYMENT_DECLINED', status: 402 });
    await expect(repo.getPayment('o1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('declines amounts over the mock limit', async () => {
    await expect(auth({ amountMinor: 600_000 })).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
  });

  it('capture moves AUTHORIZED -> CAPTURED and appends to the ledger', async () => {
    await auth();
    const c = await repo.capture({ orderId: 'o1' });
    expect(c.status).toBe('CAPTURED');
    const replay = await repo.capture({ orderId: 'o1' });
    expect(replay.replayed).toBe(true);
    const full = await repo.getPayment('o1');
    expect(full.ledger.map((l) => l.kind)).toEqual(['AUTH', 'CAPTURE']);
  });

  it('void (compensation) works only from AUTHORIZED', async () => {
    await auth();
    const v = await repo.voidAuthorization({ orderId: 'o1' });
    expect(v.status).toBe('VOIDED');
    const replay = await repo.voidAuthorization({ orderId: 'o1' });
    expect(replay.replayed).toBe(true);
  });

  it('refund (compensation after capture) works only from CAPTURED', async () => {
    await auth();
    await expect(repo.refund({ orderId: 'o1' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await repo.capture({ orderId: 'o1' });
    const r = await repo.refund({ orderId: 'o1' });
    expect(r.status).toBe('REFUNDED');
    const full = await repo.getPayment('o1');
    expect(full.ledger.map((l) => l.kind)).toEqual(['AUTH', 'CAPTURE', 'REFUND']);
  });

  it('cannot void a captured payment (must refund instead)', async () => {
    await auth();
    await repo.capture({ orderId: 'o1' });
    await expect(repo.voidAuthorization({ orderId: 'o1' })).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
