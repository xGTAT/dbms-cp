/**
 * Integration test against a REAL MongoDB (mongodb-memory-server runs an
 * actual mongod binary as a one-node replica set, so multi-document
 * transactions and the guarded $inc semantics are genuinely exercised).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { connectMongo } from '../src/repo.mongo.js';
import { menuItems, stockLevels, RESTAURANT_ID } from '../src/seed-data.js';

let replSet;
let repo;

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  repo = await connectMongo(replSet.getUri('menus'));
}, 120_000);

afterAll(async () => {
  await repo.close();
  await replSet.stop();
});

beforeEach(async () => {
  await repo.seed({ menuItems, stockLevels });
});

const margherita = (qty, mods = [{ group: 'Crust', optionId: 'thin' }]) => ({
  itemId: 'item_margherita', qty, modifiers: mods,
});

describe('menu repo (real MongoDB)', () => {
  it('serves the polymorphic menu in one read per item', async () => {
    const menu = await repo.getMenu(RESTAURANT_ID);
    expect(menu).toHaveLength(11);
    const pizza = menu.find((i) => i._id === 'item_margherita');
    expect(pizza.modifierGroups[1].options[1].portion).toBe('LEFT');
    const drink = menu.find((i) => i._id === 'item_cola');
    expect(drink.sizes).toHaveLength(2);
    expect(drink.modifierGroups).toBeUndefined(); // different shape, same collection
  });

  it('prices a pizza with nested modifiers', async () => {
    const { totalMinor } = await repo.priceOrderLines([
      margherita(2, [{ group: 'Crust', optionId: 'gf' }, { group: 'Toppings', optionId: 'xcheese' }]),
    ]);
    // (29900 + 6000 + 4000) * 2
    expect(totalMinor).toBe(79800);
  });

  it('prices a drink by size selection', async () => {
    const { totalMinor } = await repo.priceOrderLines([
      { itemId: 'item_cola', qty: 3, modifiers: [{ group: 'Size', optionId: '500' }] },
    ]);
    expect(totalMinor).toBe(18000);
  });

  it('reserves stock atomically and blocks oversell', async () => {
    await repo.reserveStock({ orderId: 'o1', lines: [margherita(4, [{ group: 'Crust', optionId: 'gf' }])] });
    // gf_base had 5, now reserved 4 -> only 1 left
    await expect(
      repo.reserveStock({ orderId: 'o2', lines: [margherita(2, [{ group: 'Crust', optionId: 'gf' }])] }),
    ).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
  });

  it('is idempotent per order: a replayed reserve does not double-reserve', async () => {
    const first = await repo.reserveStock({ orderId: 'o3', lines: [margherita(2)] });
    const replay = await repo.reserveStock({ orderId: 'o3', lines: [margherita(2)] });
    expect(replay.replayed).toBe(true);
    expect(replay.totalMinor).toBe(first.totalMinor);
    const levels = await repo.getStockLevels();
    expect(levels.find((s) => s._id.endsWith('pizza_base')).reserved).toBe(2);
  });

  it('a failed multi-item reserve reserves nothing (transaction rollback)', async () => {
    await expect(repo.reserveStock({
      orderId: 'o4',
      lines: [
        margherita(1, [{ group: 'Crust', optionId: 'thin' }, { group: 'Toppings', optionId: 'xcheese' }]),
        margherita(99, [{ group: 'Crust', optionId: 'thin' }, { group: 'Toppings', optionId: 'pep_half_left' }]),
      ],
    })).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    const levels = await repo.getStockLevels();
    for (const s of levels) expect(s.reserved).toBe(0);
  });

  it('release frees stock and is idempotent', async () => {
    await repo.reserveStock({ orderId: 'o5', lines: [margherita(3)] });
    const r1 = await repo.releaseStock({ orderId: 'o5' });
    const r2 = await repo.releaseStock({ orderId: 'o5' });
    expect(r1.released).toBe(1);
    expect(r2.released).toBe(0);
    const levels = await repo.getStockLevels();
    expect(levels.find((s) => s._id.endsWith('pizza_base')).reserved).toBe(0);
  });

  it('50 concurrent orders for 10 units never oversell (oversell guard)', async () => {
    // cheese: onHand 10. Each order takes 1 cheese via xcheese topping.
    const orders = Array.from({ length: 50 }, (_, i) => `conc_${i}`);
    const results = await Promise.allSettled(orders.map((orderId) =>
      repo.reserveStock({ orderId, lines: [margherita(1, [{ group: 'Crust', optionId: 'thin' }, { group: 'Toppings', optionId: 'xcheese' }])] }),
    ));
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    expect(ok.length).toBe(10);
    expect(failed.length).toBe(40);
    for (const f of failed) expect(f.reason.code).toBe('OUT_OF_STOCK');
    const levels = await repo.getStockLevels();
    const cheese = levels.find((s) => s._id.endsWith('cheese'));
    expect(cheese.reserved).toBe(10);
  });
});
