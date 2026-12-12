import { describe, expect, it } from 'vitest';
import {
  createColdStartVenues,
  ENTRY_QR_ANCHOR,
  type LiveVenue,
} from '@/data/mockVenues';
import {
  computeVenueTiming,
  evaluateChainedRoute,
  rankCandidateVenues,
  type ActiveWindowContext,
} from '@/utils/routeCalculator';

function makeVenue(id: string, patch: Partial<LiveVenue>): LiveVenue {
  const base = createColdStartVenues().find((v) => v.id === id)!;
  return { ...base, ...patch };
}

describe('SetRoute Step 3 — Cold Start, Group-Aware Service Modes & Multi-Stop Chaining', () => {
  it('enforces Cold Start: zero venues appear in rankings when all have isLive = false', () => {
    const cold = createColdStartVenues();
    expect(cold).toHaveLength(13);
    expect(cold.every((v) => v.isLive === false)).toBe(true);

    const res = rankCandidateVenues({
      venues: cold,
      currentOriginCoords: ENTRY_QR_ANCHOR.coords,
      groupSize: 2,
      category: 'food',
      searchQuery: '',
      remainingBudgetMinutes: 45,
      nextConcertStage: 'Main Stage',
    });

    expect(res.feasible).toHaveLength(0);
    expect(res.infeasible).toHaveLength(0);
    expect(res.offlineCount).toBe(3);
  });

  it('computes exact PARALLEL_STATIONS timing for 1-station burger shop vs 4-cabin toilets', () => {
    // 1 open station (S=1), Q=2, G=4, T_serv=3, T_dwell=12 -> ceil(2/1)*3 + ceil(4/1)*3 + 12 = 6 + 12 + 12 = 30
    const burger = makeVenue('smash-burger-lab', {
      isLive: true,
      serviceMode: 'PARALLEL_STATIONS',
      activeStations: 1,
      physicalQueue: 2,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 12,
    });
    const burgerTiming = computeVenueTiming(burger, 4);
    expect(burgerTiming.queueWaitMinutes).toBe(6);
    expect(burgerTiming.groupServiceMinutes).toBe(12);
    expect(burgerTiming.venueStayMinutes).toBe(30);

    // 4 open cabins (S=4), Q=0, G=4, T_serv=3, T_dwell=0 -> 0 + ceil(4/4)*3 + 0 = 3 min in parallel!
    const toilet = makeVenue('toalete-plaza-central', {
      isLive: true,
      serviceMode: 'PARALLEL_STATIONS',
      activeStations: 4,
      physicalQueue: 0,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 0,
    });
    const toiletTiming = computeVenueTiming(toilet, 4);
    expect(toiletTiming.queueWaitMinutes).toBe(0);
    expect(toiletTiming.groupServiceMinutes).toBe(3);
    expect(toiletTiming.venueStayMinutes).toBe(3);
  });

  it('computes exact BATCH_SESSION timing respecting batch capacity C and availableSpotsNow L', () => {
    // C=4, L=2 open now, Q=0, T_turn=10
    const booth = makeVenue('music-video-booth', {
      isLive: true,
      serviceMode: 'BATCH_SESSION',
      batchCapacity: 4,
      availableSpotsNow: 2,
      physicalQueue: 0,
      virtualQueue: 0,
      serviceMinutes: 10,
      dwellMinutes: 0,
    });

    // Group of 2 fits right into the 2 open spots (0 batches waited + 10m turn)
    expect(computeVenueTiming(booth, 2).venueStayMinutes).toBe(10);
    // Group of 4 cannot fit into 2 open spots -> waits 1 full turn (10m) + 10m turn = 20m
    expect(computeVenueTiming(booth, 4).venueStayMinutes).toBe(20);

    // C=4, L=0 (full current turn), Q=4 -> waits 2 turns (20m) + 10m = 30m
    const busyBooth = { ...booth, availableSpotsNow: 0, physicalQueue: 4 };
    expect(computeVenueTiming(busyBooth, 4).venueStayMinutes).toBe(30);
  });

  it('chains Stop 1 (Food) -> Stop 2 (Toilet) -> Main Stage and recalculates origin & remaining budget', () => {
    const windowCtx: ActiveWindowContext = {
      id: 'nova__travis',
      startHHMM: '19:30',
      endHHMM: '20:30',
      targetArrivalHHMM: '20:15',
      rawGapMinutes: 60,
      usableBudgetMinutes: 45,
      bufferMinutes: 15,
      directStageWalkMinutes: 7,
      netFreeAfterWalkMinutes: 38,
      isShortPromenadeGap: false,
      fromStage: 'Side Stage',
      toStage: 'Main Stage',
      fromArtist: 'NOVA K & BASSLINE',
      toArtist: 'TRAVIS WAVE',
    };

    const burger = makeVenue('smash-burger-lab', {
      isLive: true,
      activeStations: 2,
      physicalQueue: 2,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 12,
    });
    const toiletMain = makeVenue('toalete-nord-main', {
      isLive: true,
      activeStations: 8,
      physicalQueue: 4,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 0,
    });
    const slowRamen = makeVenue('tokyo-street-ramen', {
      isLive: true,
      activeStations: 1,
      physicalQueue: 12,
      virtualQueue: 0,
      serviceMinutes: 4,
      dwellMinutes: 15,
    });

    // After selecting Stop 1 (Smash Burger), origin moves to Smash Burger and budget shrinks!
    const afterStop1 = evaluateChainedRoute({
      initialOrigin: ENTRY_QR_ANCHOR,
      stops: [burger],
      groupSize: 2,
      windowContext: windowCtx,
    });

    expect(afterStop1.currentOriginLabel).toBe('Smash Burger Lab');
    expect(afterStop1.remainingBudgetForNextStop).toBe(
      45 - afterStop1.elapsedMinutes,
    );

    // Rank Stop 2 candidates starting from Smash Burger with remaining budget
    const nextCandidates = rankCandidateVenues({
      venues: [burger, toiletMain, slowRamen],
      currentOriginCoords: afterStop1.currentOriginCoords,
      groupSize: 2,
      category: 'all',
      searchQuery: '',
      excludeVenueIds: new Set([burger.id]),
      remainingBudgetMinutes: afterStop1.remainingBudgetForNextStop,
      nextConcertStage: windowCtx.toStage,
    });

    expect(nextCandidates.feasible.map((c) => c.venue.id)).toEqual([
      'toalete-nord-main',
    ]);
    expect(nextCandidates.infeasible.map((c) => c.venue.id)).toEqual([
      'tokyo-street-ramen',
    ]);

    // Full 2-stop chain stays inside 45 min usable budget!
    const fullChain = evaluateChainedRoute({
      initialOrigin: ENTRY_QR_ANCHOR,
      stops: [burger, toiletMain],
      groupSize: 2,
      windowContext: windowCtx,
    });
    expect(fullChain.fitsInBudget).toBe(true);
    expect(fullChain.reserveLeftMinutes).toBeGreaterThanOrEqual(0);
  });
});
