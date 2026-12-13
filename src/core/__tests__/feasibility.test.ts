import { describe, expect, it } from 'vitest';
import {
  getWalkMinutesBetweenCoords,
  PLAZA_ANCHOR,
  STAGE_ANCHORS,
} from '../../data/mockVenues.js';
import { applyFestivalCommand } from '../domain/reducer.js';
import { buildSessionId, createDefaultLiveFestivalState } from '../domain/seed.js';
import { verifySlotFeasibility } from '../solver/feasibility.js';

describe('Spatio-Temporal & Hybrid Feasibility Verifier', () => {
  it('computes exact Euclidean walk times for twin West & East Video Booths with zero hardcoded overrides', () => {
    const state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const west = state.venues.find((v) => v.id === 'music-video-booth-west')!;
    const east = state.venues.find((v) => v.id === 'music-video-booth-east')!;

    expect(
      getWalkMinutesBetweenCoords(STAGE_ANCHORS['Side Stage'].coords, east.coords),
    ).toBe(5);
    expect(
      getWalkMinutesBetweenCoords(east.coords, STAGE_ANCHORS['Main Stage'].coords),
    ).toBe(8);
    expect(
      getWalkMinutesBetweenCoords(STAGE_ANCHORS['Side Stage'].coords, west.coords),
    ).toBe(8);
    expect(
      getWalkMinutesBetweenCoords(PLAZA_ANCHOR.coords, west.coords),
    ).toBe(6);
  });

  it('enforces T-3m check-in cutoff and concert arrival buffer, and fails cutoff when Side Stage runs +15m late', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145, // 19:05
    });

    const upserted = applyFestivalCommand(
      state,
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_test_fan',
        groupSize: 4,
        originAnchorId: 'Side Stage',
        boundOriginSetId: 'nova-k-bassline', // ends 19:30 on Side Stage
        mustSeeSetIds: ['nova-k-bassline', 'travis-wave'], // TRAVIS WAVE starts 20:30 on Main Stage
        targetNextSetId: 'travis-wave',
        bufferMinutes: 15, // target arrival 20:15
      },
      1_000_000,
    );
    state = upserted.snapshot;
    const crew = state.crews.crew_test_fan;

    const east1935 = state.sessions[buildSessionId('music-video-booth-east', 1175)]; // cutoff 19:32
    const east1950 = state.sessions[buildSessionId('music-video-booth-east', 1190)]; // cutoff 19:47
    const east2005 = state.sessions[buildSessionId('music-video-booth-east', 1205)]; // ends 20:15

    // 19:35 misses cutoff 19:32 because 19:30 + 5m walk = 19:35 (-3m)
    const ev1935 = verifySlotFeasibility({
      crew,
      session: east1935,
      venues: state.venues,
      bookings: {},
      effectiveClockMin: state.effectiveClockMin,
      effectiveLineup: state.effectiveLineup,
    });
    expect(ev1935.feasible).toBe(false);
    expect(ev1935.failureCode).toBe('CUTOFF_MISSED');
    expect(ev1935.deficitMinutes).toBe(3);

    // 19:50 is temporally feasible (arrive 19:35 <= 19:47 cutoff [+12m]; Main Stage arrival 20:08 <= 20:15 [+7m])
    const ev1950Open = verifySlotFeasibility({
      crew,
      session: east1950,
      venues: state.venues,
      bookings: {},
      effectiveClockMin: state.effectiveClockMin,
      effectiveLineup: state.effectiveLineup,
    });
    expect(ev1950Open.feasible).toBe(true);
    expect(ev1950Open.cutoffMarginMin).toBe(12);
    expect(ev1950Open.concertMarginMin).toBe(7);

    // 20:05–20:15 misses TRAVIS WAVE 20:15 target by 8m (20:15 + 8m = 20:23), and offers a REDUCE_BUFFER relaxation to 7m!
    const ev2005 = verifySlotFeasibility({
      crew,
      session: east2005,
      venues: state.venues,
      bookings: {},
      effectiveClockMin: state.effectiveClockMin,
      effectiveLineup: state.effectiveLineup,
    });
    expect(ev2005.feasible).toBe(false);
    expect(ev2005.failureCode).toBe('CONCERT_CONFLICT');
    expect(ev2005.deficitMinutes).toBe(8);
    expect(
      ev2005.relaxations.some(
        (r) => r.kind === 'REDUCE_BUFFER' && r.suggestedBufferMin === 7,
      ),
    ).toBe(true);

    // BREAK TEST: Side Stage runs +15 min late -> NOVA K ends at 19:45 -> 19:45 + 5m walk = 19:50 > 19:47 cutoff!
    const delayed = applyFestivalCommand(
      state,
      {
        type: 'SET_STAGE_OVERRIDE',
        kind: 'STAGE_DELAY',
        stage: 'Side Stage',
        delayMinutes: 15,
      },
      1_001_000,
    );
    state = delayed.snapshot;
    const ev1950AfterDelay = verifySlotFeasibility({
      crew: state.crews.crew_test_fan,
      session: state.sessions[east1950.id],
      venues: state.venues,
      bookings: {},
      effectiveClockMin: state.effectiveClockMin,
      effectiveLineup: state.effectiveLineup,
    });
    expect(ev1950AfterDelay.feasible).toBe(false);
    expect(ev1950AfterDelay.failureCode).toBe('CUTOFF_MISSED');
    expect(ev1950AfterDelay.deficitMinutes).toBe(3);
  });

  it('partitions chained PARALLEL_STATIONS flow stops around a session and generates flow substitution relaxations', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });

    // Crew free from 19:05 at Side Stage, heading to LUNA NOIR at 21:00 on Pulse Stage (15m buffer -> 20:45)
    // Evaluating East 19:50-20:00 with a quick toilet stop + taco stop
    const upserted = applyFestivalCommand(
      state,
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_hybrid',
        groupSize: 3,
        originAnchorId: 'Side Stage',
        manualAvailableFromMin: 1145,
        mustSeeSetIds: ['luna-noir'],
        targetNextSetId: 'luna-noir',
        bufferMinutes: 15,
        chainedFlowVenueIds: ['toalete-plaza-central', 'taco-cartel'],
      },
      1_000_000,
    );
    state = upserted.snapshot;

    const east1950 = state.sessions[buildSessionId('music-video-booth-east', 1190)];
    const ev = verifySlotFeasibility({
      crew: state.crews.crew_hybrid,
      session: east1950,
      venues: state.venues,
      bookings: {},
      effectiveClockMin: state.effectiveClockMin,
      effectiveLineup: state.effectiveLineup,
    });

    expect(ev.feasible).toBe(true);
    expect(ev.preFlowStops.length + ev.postFlowStops.length).toBe(2);

    // Now test counterfactual substitution when a slow Ramen stop (high queue) breaks a tight window
    state = applyFestivalCommand(
      state,
      {
        type: 'PATCH_VENUE',
        venueId: 'tokyo-street-ramen',
        patch: { physicalQueue: 30, activeStations: 1 },
      },
      1_001_000,
    ).snapshot;

    const tightCrew = {
      ...state.crews.crew_hybrid,
      manualAvailableFromMin: 1170, // 19:30
      mustSeeSetIds: ['travis-wave'],
      targetNextSetId: 'travis-wave', // 20:30 - 15m = 20:15
      chainedFlowVenueIds: ['tokyo-street-ramen'],
    };

    const tightEval = verifySlotFeasibility({
      crew: tightCrew,
      session: east1950,
      venues: state.venues,
      bookings: {},
      effectiveClockMin: state.effectiveClockMin,
      effectiveLineup: state.effectiveLineup,
    });

    expect(tightEval.feasible).toBe(false);
    expect(
      tightEval.relaxations.some(
        (r) => r.kind === 'DROP_FLOW_STOP' || r.kind === 'SUBSTITUTE_FLOW_STOP',
      ),
    ).toBe(true);
  });
});
