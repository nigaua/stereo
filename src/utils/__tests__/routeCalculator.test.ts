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

describe('SetRoute Step 3 — Cold Start, Parallel Station Free-Slot Math & Multi-Stop Chaining', () => {
  it('enforces Cold Start: zero venues appear in rankings when all have isLive = false', () => {
    const cold = createColdStartVenues();
    expect(cold).toHaveLength(13);
    expect(cold.every((v) => v.isLive === false)).toBe(true);

    // Defaults: food/drinks/merch => groupOrderTogether = true; toilet/entertainment => false
    expect(cold.find((v) => v.id === 'smash-burger-lab')?.groupOrderTogether).toBe(true);
    expect(cold.find((v) => v.id === 'neon-cocktail-bar')?.groupOrderTogether).toBe(true);
    expect(cold.find((v) => v.id === 'nibiru-official-drop-store')?.groupOrderTogether).toBe(true);
    expect(cold.find((v) => v.id === 'toalete-plaza-central')?.groupOrderTogether).toBe(false);
    expect(cold.find((v) => v.id === 'music-video-booth')?.groupOrderTogether).toBe(false);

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

  it('gives identical 0m queue wait for (2 stations, 1 in queue) and (1 station, 0 in queue) on a counter venue, and +serviceMinutes for (1 station, 1 in queue)', () => {
    const twoStationsOneQueued = makeVenue('smash-burger-lab', {
      isLive: true,
      serviceMode: 'PARALLEL_STATIONS',
      activeStations: 2,
      groupOrderTogether: true,
      physicalQueue: 1,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 12,
    });
    const oneStationZeroQueued = makeVenue('smash-burger-lab', {
      isLive: true,
      serviceMode: 'PARALLEL_STATIONS',
      activeStations: 1,
      groupOrderTogether: true,
      physicalQueue: 0,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 12,
    });
    const oneStationOneQueued = makeVenue('smash-burger-lab', {
      isLive: true,
      serviceMode: 'PARALLEL_STATIONS',
      activeStations: 1,
      groupOrderTogether: true,
      physicalQueue: 1,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 12,
    });

    const t2s1q = computeVenueTiming(twoStationsOneQueued, 4);
    const t1s0q = computeVenueTiming(oneStationZeroQueued, 4);
    const t1s1q = computeVenueTiming(oneStationOneQueued, 4);

    // 2 stations + 1 person ahead => 1 free station NOW => 0m queue wait, pure serviceMinutes, identical to (1 station, 0 queue)!
    expect(t2s1q.queueWaitMinutes).toBe(0);
    expect(t2s1q.groupServiceMinutes).toBe(3);
    expect(t2s1q.venueStayMinutes).toBe(15);

    expect(t1s0q.queueWaitMinutes).toBe(0);
    expect(t1s0q.groupServiceMinutes).toBe(3);
    expect(t1s0q.venueStayMinutes).toBe(15);
    expect(t2s1q.venueStayMinutes).toBe(t1s0q.venueStayMinutes);

    // 1 station + 1 person ahead => +serviceMinutes queue wait (3m) + 3m order + 12m dwell = 18m
    expect(t1s1q.queueWaitMinutes).toBe(3);
    expect(t1s1q.groupServiceMinutes).toBe(3);
    expect(t1s1q.venueStayMinutes).toBe(18);
  });

  it('computes individual-cabin PARALLEL_STATIONS timing accurately for toilets (groupOrderTogether = false)', () => {
    // 4 cabins, Q=0, G=4, T_serv=3 -> all 4 enter simultaneously: 0m queue + 3m service = 3m
    const wcEmpty = makeVenue('toalete-plaza-central', {
      isLive: true,
      serviceMode: 'PARALLEL_STATIONS',
      activeStations: 4,
      groupOrderTogether: false,
      physicalQueue: 0,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 0,
    });
    expect(computeVenueTiming(wcEmpty, 4)).toMatchObject({
      queueWaitMinutes: 0,
      groupServiceMinutes: 3,
      venueStayMinutes: 3,
    });

    // 4 cabins, Q=2, G=4, T_serv=3 -> 2 cabins free NOW (queueWait=0), total ceil(6/4)*3 = 6m -> groupService = 6m
    const wcPartial = { ...wcEmpty, physicalQueue: 2 };
    expect(computeVenueTiming(wcPartial, 4)).toMatchObject({
      queueWaitMinutes: 0,
      groupServiceMinutes: 6,
      venueStayMinutes: 6,
    });

    // 4 cabins, Q=4, G=4, T_serv=3 -> all 4 busy (queueWait=floor(4/4)*3 = 3m), total ceil(8/4)*3 = 6m -> groupService = 3m
    const wcFullWave = { ...wcEmpty, physicalQueue: 4 };
    expect(computeVenueTiming(wcFullWave, 4)).toMatchObject({
      queueWaitMinutes: 3,
      groupServiceMinutes: 3,
      venueStayMinutes: 6,
    });
  });

  it('computes exact BATCH_SESSION timing respecting batch capacity C and availableSpotsNow L', () => {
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

    expect(computeVenueTiming(booth, 2).venueStayMinutes).toBe(10);
    expect(computeVenueTiming(booth, 4).venueStayMinutes).toBe(20);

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
      groupOrderTogether: true,
      physicalQueue: 2,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 12,
    });
    const toiletMain = makeVenue('toalete-nord-main', {
      isLive: true,
      activeStations: 8,
      groupOrderTogether: false,
      physicalQueue: 4,
      virtualQueue: 0,
      serviceMinutes: 3,
      dwellMinutes: 0,
    });
    const slowRamen = makeVenue('tokyo-street-ramen', {
      isLive: true,
      activeStations: 1,
      groupOrderTogether: true,
      physicalQueue: 12,
      virtualQueue: 0,
      serviceMinutes: 4,
      dwellMinutes: 15,
    });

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
