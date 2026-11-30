import { describe, it, expect, beforeEach } from 'vitest';
import { makeMemoryRepo } from '../src/repo.memory.js';

// VIT Pune, Bibwewadi neighborhood
const PICKUP = { lat: 18.4636, lng: 73.8681 };
let repo;
beforeEach(async () => {
  repo = makeMemoryRepo();
  await repo.seedDrivers([
    { name: 'Aarav', lat: 18.4640, lng: 73.8685 },   // ~50 m
    { name: 'Ishaan', lat: 18.4700, lng: 73.8750 },  // ~1 km
    { name: 'FarAway', lat: 18.5200, lng: 73.9300 }, // ~9 km, outside 5 km
  ]);
});

describe('dispatch repo', () => {
  it('assigns the nearest available driver', async () => {
    const r = await repo.assignDriver({ orderId: 'o1', pickup: PICKUP });
    expect(r.name).toBe('Aarav');
    expect(r.status).toBe('ASSIGNED');
  });

  it('marks the driver BUSY so the next order gets the second-nearest', async () => {
    await repo.assignDriver({ orderId: 'o1', pickup: PICKUP });
    const r2 = await repo.assignDriver({ orderId: 'o2', pickup: PICKUP });
    expect(r2.name).toBe('Ishaan');
  });

  it('throws NO_DRIVER when nobody is in range (saga case A trigger)', async () => {
    await repo.assignDriver({ orderId: 'o1', pickup: PICKUP });
    await repo.assignDriver({ orderId: 'o2', pickup: PICKUP });
    await expect(repo.assignDriver({ orderId: 'o3', pickup: PICKUP, radiusM: 5000 }))
      .rejects.toMatchObject({ code: 'NO_DRIVER', status: 409 });
  });

  it('assign is idempotent per order (replay returns original driver)', async () => {
    const first = await repo.assignDriver({ orderId: 'o1', pickup: PICKUP });
    const replay = await repo.assignDriver({ orderId: 'o1', pickup: PICKUP });
    expect(replay.replayed).toBe(true);
    expect(replay.driver_id).toBe(first.driver_id);
    const drivers = await repo.listDrivers();
    expect(drivers.filter((d) => d.status === 'BUSY')).toHaveLength(1);
  });

  it('release frees the driver and is idempotent', async () => {
    const a = await repo.assignDriver({ orderId: 'o1', pickup: PICKUP });
    const r1 = await repo.releaseDriver({ orderId: 'o1' });
    const r2 = await repo.releaseDriver({ orderId: 'o1' });
    expect(r1.released).toBe(1);
    expect(r2.released).toBe(0);
    const d = (await repo.listDrivers()).find((x) => x.driver_id === a.driver_id);
    expect(d.status).toBe('AVAILABLE');
    // and the freed driver can be assigned again
    const again = await repo.assignDriver({ orderId: 'o9', pickup: PICKUP });
    expect(again.driver_id).toBe(a.driver_id);
  });
});
