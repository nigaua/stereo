import type { Redis } from '@upstash/redis';
import { describe, expect, it } from 'vitest';
import {
  runDeterministicFallbackPlanner,
} from '../agent/geminiFestivalAgent.js';
import {
  computeEffectiveFestivalMinutes,
  computeEffectiveFestivalSeconds,
} from '../domain/clockAndLineup.js';
import { applyFestivalCommand } from '../domain/reducer.js';
import { buildSessionId, createDefaultLiveFestivalState } from '../domain/seed.js';
import {
  FESTIVAL_REDIS_STATE_KEY,
  FESTIVAL_REDIS_VER_KEY,
  InMemoryCasFestivalRepository,
  UpstashCasFestivalRepository,
} from '../repository/festivalRepository.js';

function createFakeUpstashRedis(options?: {
  injectTornMgetOnce?: boolean;
}): {
  redis: Redis;
  kv: Map<string, string>;
  mgetCalls: number;
  evalCalls: number;
} {
  const kv = new Map<string, string>();
  let mgetCalls = 0;
  let evalCalls = 0;
  let injectedTorn = false;

  const fake = {
    async mget(...keys: string[]) {
      mgetCalls += 1;
      const flatKeys = Array.isArray(keys[0])
        ? (keys[0] as unknown as string[])
        : keys;

      if (
        options?.injectTornMgetOnce &&
        !injectedTorn &&
        kv.has(FESTIVAL_REDIS_VER_KEY) &&
        kv.has(FESTIVAL_REDIS_STATE_KEY)
      ) {
        injectedTorn = true;
        // Simulate a corrupted/torn version vs document mismatch (ver='99', state.version=1)
        return ['99', kv.get(FESTIVAL_REDIS_STATE_KEY) ?? null];
      }

      return flatKeys.map((k) => kv.get(k) ?? null);
    },
    async eval(_script: string, keys: string[], args: string[]) {
      evalCalls += 1;
      const [verKey, stateKey] = keys;
      const [expectedVer, nextVer, serializedState] = args;
      const cur = kv.get(verKey);
      if ((!cur && expectedVer === '0') || cur === expectedVer) {
        kv.set(verKey, String(nextVer));
        kv.set(stateKey, String(serializedState));
        return 1;
      }
      return 0;
    },
  };

  return {
    redis: fake as unknown as Redis,
    kv,
    get mgetCalls() {
      return mgetCalls;
    },
    get evalCalls() {
      return evalCalls;
    },
  };
}

describe('Reviewer Regression Suite: Upstash CAS, Clock Wrap, Double-Booking & NL Edge Cases', () => {
  it('executes UpstashCasFestivalRepository via atomic mget + Lua eval CAS and guards against torn version reads', async () => {
    const mock = createFakeUpstashRedis();
    const repo = new UpstashCasFestivalRepository(mock.redis);

    // 1. Initial read seeds Redis atomically via expectedVer='0'
    const snap1 = await repo.getSnapshot(1_000_000);
    expect(snap1.version).toBe(1);
    expect(snap1.venues).toHaveLength(14);
    expect(mock.mgetCalls).toBeGreaterThanOrEqual(1);
    expect(mock.evalCalls).toBe(1);

    // 2. Command mutation increments version via Lua CAS
    const cmdRes = await repo.executeCommand(
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_upstash',
        name: 'Grup Upstash',
        groupSize: 4,
      },
      1_000_500,
    );
    expect(cmdRes.ok).toBe(true);
    expect(cmdRes.snapshot.version).toBe(2);
    expect(mock.kv.get(FESTIVAL_REDIS_VER_KEY)).toBe('2');

    // 3. Torn version guard: if rawVer != state.version, never commits stale state over newer version
    const tornMock = createFakeUpstashRedis({ injectTornMgetOnce: true });
    const tornRepo = new UpstashCasFestivalRepository(tornMock.redis);
    await tornRepo.getSnapshot(1_000_000); // seeds v1
    const resAfterTorn = await tornRepo.executeCommand(
      {
        type: 'PATCH_VENUE',
        venueId: 'taco-cartel',
        patch: { physicalQueue: 11 },
      },
      1_001_000,
    );
    expect(resAfterTorn.ok).toBe(true);
    expect(
      resAfterTorn.snapshot.venues.find((v) => v.id === 'taco-cartel')
        ?.physicalQueue,
    ).toBe(11);
  });

  it('keeps UI clock (computeEffectiveFestivalSeconds) and backend solver clock (computeEffectiveFestivalMinutes) identical past 03:00 wrap', () => {
    const clock = {
      mode: 'FESTIVAL_ANCHOR' as const,
      anchorFestivalMinutes: 1615, // 02:55
      anchorWallMs: 1_000_000,
    };
    const tenMinLaterMs = 1_000_000 + 10 * 60_000; // wraps +5m past 03:00 -> 16:05 (965)
    const backendMin = computeEffectiveFestivalMinutes(clock, tenMinLaterMs);
    const uiClock = computeEffectiveFestivalSeconds(clock, tenMinLaterMs);

    expect(backendMin).toBe(965);
    expect(uiClock.minutes).toBe(backendMin);
    expect(uiClock.hhmm).toBe('16:05');
  });

  it('seeds active upcoming bookings even during late Bucharest evening hours (22:30) and anchors RESET_LIVE_FESTIVAL to 19:05', () => {
    // 2026-12-13T20:30:00Z = 22:30 Europe/Bucharest (UTC+2)
    const lateEveningMs = Date.parse('2026-12-13T20:30:00Z');
    const lateBoot = createDefaultLiveFestivalState(lateEveningMs);

    expect(lateBoot.clock.mode).toBe('WALL_CLOCK');
    expect(lateBoot.effectiveClockHHMM).toBe('22:30');
    // Must still have active upcoming seeded bookings rather than 0!
    expect(Object.keys(lateBoot.bookings).length).toBeGreaterThanOrEqual(6);
    expect(lateBoot.kpiSummary.totalBookedSeats).toBeGreaterThan(0);

    // Clicking "Re-Seed Live (19:05)" at 22:30 Bucharest time must anchor explicitly to 19:05!
    const reseeded = applyFestivalCommand(
      lateBoot,
      { type: 'RESET_LIVE_FESTIVAL' },
      lateEveningMs + 1000,
    );
    expect(reseeded.ok).toBe(true);
    expect(reseeded.snapshot.effectiveClockHHMM).toBe('19:05');
    expect(reseeded.snapshot.bookings.bk_seed_west_1920).toBeDefined();
  });

  it('ensures seeded crews have physically consistent non-overlapping bookings and blocks double-booking across simultaneous booths', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });

    // Every seeded booking must match its crew's groupSize and no crew may hold 2 bookings at the same timestamp
    const seenByCrew = new Map<string, number[]>();
    for (const bk of Object.values(state.bookings)) {
      const crew = state.crews[bk.crewId]!;
      expect(crew).toBeDefined();
      expect(bk.partySize).toBe(crew.groupSize);
      const sess = state.sessions[bk.sessionId]!;
      const arr = seenByCrew.get(crew.id) ?? [];
      expect(arr.includes(sess.startMin)).toBe(false);
      arr.push(sess.startMin);
      seenByCrew.set(crew.id, arr);
    }

    // Create a crew and book West 20:05; attempting to also book East 20:05 must be rejected!
    state = applyFestivalCommand(
      state,
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_no_clone',
        groupSize: 4,
        originAnchorId: 'PLAZA_CENTRAL',
      },
      1_000_100,
    ).snapshot;

    const firstBook = applyFestivalCommand(
      state,
      {
        type: 'BOOK_SESSION',
        crewId: 'crew_no_clone',
        sessionId: buildSessionId('music-video-booth-west', 1205),
      },
      1_000_200,
    );
    expect(firstBook.ok).toBe(true);
    state = firstBook.snapshot;

    const overlappingBook = applyFestivalCommand(
      state,
      {
        type: 'BOOK_SESSION',
        crewId: 'crew_no_clone',
        sessionId: buildSessionId('music-video-booth-east', 1205),
      },
      1_000_300,
    );
    expect(overlappingBook.ok).toBe(false);
    if (!overlappingBook.ok) {
      expect(overlappingBook.error).toContain('Se suprapune cu rezervarea');
    }
  });

  it('attributes SolverDecisionTrace to the requested equivalenceGroup instead of an unrelated venue', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });

    state = applyFestivalCommand(
      state,
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_trace_check',
        groupSize: 4,
        originAnchorId: 'Side Stage',
        boundOriginSetId: 'nova-k-bassline',
        mustSeeSetIds: ['nova-k-bassline', 'travis-wave'],
        targetNextSetId: 'travis-wave',
        bufferMinutes: 15,
      },
      1_000_100,
    ).snapshot;

    state = applyFestivalCommand(
      state,
      {
        type: 'CREATE_STANDBY',
        crewId: 'crew_trace_check',
        equivalenceGroup: 'video-booth',
      },
      1_000_200,
    ).snapshot;

    const latestTrace = state.solverTraces[0];
    expect(latestTrace).toBeDefined();
    expect(latestTrace.equivalenceGroup).toBe('video-booth');
    expect(latestTrace.openSessionLabel ?? '').not.toContain('Custom Sneaker Bar');
  });

  it('handles 2-digit & word group sizes (10, "cinci"), multi-turn origin changes, and avoids "da" false-positive swap acceptance', async () => {
    const initial = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const repo = new InMemoryCasFestivalRepository({ initialState: initial });

    // 1. 2-digit group size (10 people -> rejected from 4-seat Video Booth, suggests Giant Wheel max 12)
    const tenTurn = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_ten',
      message: 'Suntem 10 persoane și vrem la Video Booth.',
      nowMs: 1_000_100,
    });
    expect(tenTurn.snapshot.crews.crew_ten.groupSize).toBe(10);
    expect(tenTurn.replyText).toContain('10 persoane');
    expect(tenTurn.replyText).toContain('Nibiru Giant Wheel');

    // 2. Romanian word number ("cinci" -> 5 people -> rejected from 4-seat Video Booth)
    const wordFiveTurn = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_word_five',
      message: 'Suntem cinci prieteni și vrem la Video Booth.',
      nowMs: 1_000_200,
    });
    expect(wordFiveTurn.snapshot.crews.crew_word_five.groupSize).toBe(5);
    expect(wordFiveTurn.replyText).toContain('5 persoane');

    // 3. Multi-turn origin change clears stale boundOriginSetId AND "da" ("give") does not falsely accept pending swap!
    await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_multiturn',
      message:
        'Suntem 4 la Side Stage până la 19:30, vrem Video Booth și apoi Travis Wave pe Main Stage cu 15 min înainte.',
      nowMs: 1_000_300,
    });

    // Trigger pending swap offer for crew_multiturn
    await repo.executeCommand(
      {
        type: 'CANCEL_BOOKING',
        bookingId: 'bk_seed_west_1920',
        asStaff: true,
      },
      1_000_400,
    );

    // Ask a food question containing Romanian verb "da" ("give") while offer is pending!
    const foodAsk = await runDeterministicFallbackPlanner({
      repository: repo,
      crewId: 'crew_multiturn',
      message: 'Îmi poți da o variantă de mâncare rapidă? Acum suntem la Plaza Central.',
      nowMs: 1_000_500,
    });

    // Must NOT have accepted the swap offer, MUST have created a food queue route, and MUST have cleared boundOriginSetId!
    const stillPending = Object.values(foodAsk.snapshot.swapEscrows).find(
      (e) =>
        e.status === 'PENDING' &&
        e.hops.some((h) => h.crewId === 'crew_multiturn' && h.consent === 'PENDING'),
    );
    expect(stillPending).toBeDefined();
    expect(foodAsk.snapshot.crews.crew_multiturn.originAnchorId).toBe(
      'PLAZA_CENTRAL',
    );
    expect(foodAsk.snapshot.crews.crew_multiturn.boundOriginSetId).toBeNull();
    expect(
      Object.values(foodAsk.snapshot.flowPasses).some(
        (fp) => fp.crewId === 'crew_multiturn' && fp.status === 'ACTIVE',
      ),
    ).toBe(true);
  });
});
