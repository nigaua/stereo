import { describe, expect, it } from 'vitest';
import { createColdStartVenues } from '../../data/mockVenues';
import {
  applyQueueJoin,
  applyQueueLeave,
  applyVenuePatch,
  buildOrderedVenuesFromHash,
} from '../liveVenuesStore';

describe('liveVenuesStore', () => {
  it('applies clamped venue patches and enforces availableSpotsNow <= batchCapacity', () => {
    const [burger] = createColdStartVenues(1000);
    const updated = applyVenuePatch(
      burger,
      {
        isLive: true,
        serviceMode: 'BATCH_SESSION',
        batchCapacity: 6,
        availableSpotsNow: 12,
        physicalQueue: -5,
        virtualQueue: 999,
        serviceMinutes: 0,
        dwellMinutes: 200,
      },
      2000,
    );

    expect(updated.isLive).toBe(true);
    expect(updated.serviceMode).toBe('BATCH_SESSION');
    expect(updated.batchCapacity).toBe(6);
    expect(updated.availableSpotsNow).toBe(6);
    expect(updated.physicalQueue).toBe(0);
    expect(updated.virtualQueue).toBe(500);
    expect(updated.serviceMinutes).toBe(1);
    expect(updated.dwellMinutes).toBe(120);
    expect(updated.updatedAtMs).toBe(2000);
  });

  it('joins and leaves virtual queue with clamping to 1..20 and floor 0', () => {
    const [burger] = createColdStartVenues(1000);
    const joined = applyQueueJoin(burger, 4, 2000);
    expect(joined.virtualQueue).toBe(4);

    const joinedClamped = applyQueueJoin(joined, 99, 3000);
    expect(joinedClamped.virtualQueue).toBe(24);

    const left = applyQueueLeave(joinedClamped, 30, 4000);
    expect(left.virtualQueue).toBe(4);

    const leftFloor = applyQueueLeave(left, 10, 5000);
    expect(leftFloor.virtualQueue).toBe(0);
  });

  it('rebuilds all 13 venues in canonical order from Redis hash objects or JSON strings', () => {
    const defaults = createColdStartVenues(1000);
    const liveBurger = applyVenuePatch(
      defaults[0],
      { isLive: true, physicalQueue: 7 },
      2500,
    );
    const liveWheel = applyVenuePatch(
      defaults[4],
      { isLive: true, availableSpotsNow: 3 },
      2600,
    );

    const ordered = buildOrderedVenuesFromHash(
      {
        _version: 5,
        [liveBurger.id]: liveBurger,
        [liveWheel.id]: JSON.stringify(liveWheel),
      },
      3000,
    );

    expect(ordered).toHaveLength(defaults.length);
    expect(ordered[0].id).toBe(defaults[0].id);
    expect(ordered[0].isLive).toBe(true);
    expect(ordered[0].physicalQueue).toBe(7);
    expect(ordered[4].id).toBe(defaults[4].id);
    expect(ordered[4].isLive).toBe(true);
    expect(ordered[4].availableSpotsNow).toBe(3);
    expect(ordered[1].isLive).toBe(false);
  });
});
