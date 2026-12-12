import { describe, expect, it } from 'vitest';
import {
  ENTRY_QR_ANCHOR,
  INITIAL_MOCK_VENUES,
  STAGE_ANCHORS,
} from '@/data/mockVenues';
import {
  calculateVenueRanking,
  computeQueueWaitMinutes,
  computeWalkMinutes,
  type ActiveWindowContext,
} from '@/utils/activityCalculator';

describe('SetRoute Step 2 — Fastest-Completion Activity Ranking Calculator', () => {
  it('computes deterministic walk (2-11 min), queue wait, enter time, and total completion time', () => {
    const ranked = calculateVenueRanking({
      venues: INITIAL_MOCK_VENUES,
      startPoint: ENTRY_QR_ANCHOR,
      category: 'all',
    });

    expect(ranked).toHaveLength(10);

    for (const item of ranked) {
      expect(item.walkMinutes).toBeGreaterThanOrEqual(2);
      expect(item.walkMinutes).toBeLessThanOrEqual(11);
      expect(item.queueWaitMinutes).toBe(
        computeQueueWaitMinutes(
          item.venue.peopleInQueue,
          item.venue.throughputPerMin,
        ),
      );
      expect(item.timeToEnterMinutes).toBe(
        item.walkMinutes + item.queueWaitMinutes,
      );
      expect(item.totalCompletionMinutes).toBe(
        item.walkMinutes +
          item.queueWaitMinutes +
          item.activityDurationMinutes,
      );
    }

    // Verify ascending totalCompletionMinutes sort order
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i].totalCompletionMinutes).toBeGreaterThanOrEqual(
        ranked[i - 1].totalCompletionMinutes,
      );
    }

    // Music Video Booth from Entry QR matches the 21 min / 11 min enter baseline
    const booth = ranked.find((r) => r.venue.id === 'music-video-booth')!;
    expect(booth.walkMinutes).toBe(3);
    expect(booth.queueWaitMinutes).toBe(8);
    expect(booth.timeToEnterMinutes).toBe(11);
    expect(booth.totalCompletionMinutes).toBe(21);
  });

  it('filters by category and ranks Entertainment fastest-first', () => {
    const ent = calculateVenueRanking({
      venues: INITIAL_MOCK_VENUES,
      startPoint: ENTRY_QR_ANCHOR,
      category: 'entertainment',
    });

    expect(ent.map((r) => r.venue.id)).toEqual([
      'music-video-booth',
      'vr-laser-arena',
      'nibiru-giant-wheel',
    ]);
    expect(ent[0].rank).toBe(1);
    expect(ent[2].rank).toBe(3);
  });

  it('pushes unsafe venues below safe venues when a tight concert window is active', () => {
    const tightWindow: ActiveWindowContext = {
      id: 'saint-jade__kobra-x',
      startHHMM: '23:45',
      endHHMM: '00:15',
      windowMinutes: 30,
      fromStage: 'Main Stage',
      toStage: 'Main Stage',
      fromArtist: 'SAINT JADE',
      toArtist: 'KOBRA X',
    };

    const ranked = calculateVenueRanking({
      venues: INITIAL_MOCK_VENUES,
      startPoint: ENTRY_QR_ANCHOR,
      category: 'all',
      windowContext: tightWindow,
    });

    const firstUnsafeIdx = ranked.findIndex((r) => !r.fitsInWindow);
    expect(firstUnsafeIdx).toBeGreaterThan(0);

    // Every item before firstUnsafeIdx fits with bufferLeftMinutes >= 0
    for (let i = 0; i < firstUnsafeIdx; i++) {
      expect(ranked[i].fitsInWindow).toBe(true);
      expect(ranked[i].bufferLeftMinutes).toBeGreaterThanOrEqual(0);
    }
    // Every item from firstUnsafeIdx onward fails fitsInWindow with negative buffer
    for (let i = firstUnsafeIdx; i < ranked.length; i++) {
      expect(ranked[i].fitsInWindow).toBe(false);
      expect(ranked[i].bufferLeftMinutes).toBeLessThan(0);
    }
  });

  it('re-ranks dynamically when queue telemetry changes (ready for Step 3 Staff updates)', () => {
    const boostedQueueVenues = INITIAL_MOCK_VENUES.map((v) =>
      v.id === 'taco-cartel' ? { ...v, peopleInQueue: 45 } : v,
    );

    const foodDefault = calculateVenueRanking({
      venues: INITIAL_MOCK_VENUES,
      startPoint: STAGE_ANCHORS['Side Stage'],
      category: 'food',
    });
    const foodCrowded = calculateVenueRanking({
      venues: boostedQueueVenues,
      startPoint: STAGE_ANCHORS['Side Stage'],
      category: 'food',
    });

    expect(foodDefault[0].venue.id).toBe('taco-cartel');
    expect(foodCrowded[0].venue.id).not.toBe('taco-cartel');
    expect(computeWalkMinutes(ENTRY_QR_ANCHOR.coords, ENTRY_QR_ANCHOR.coords)).toBe(0);
  });
});
