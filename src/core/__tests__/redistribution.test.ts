import { describe, expect, it } from 'vitest';
import { applyFestivalCommand, tickFestivalState } from '../domain/reducer.js';
import { buildSessionId, createDefaultLiveFestivalState } from '../domain/seed.js';

describe('Bounded Augmenting-Chain Redistribution Solver & Break Tests', () => {
  it('enforces group atomicity: rejects a 5-person crew from a 4-seat Video Booth without splitting the group', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });

    state = applyFestivalCommand(
      state,
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_five',
        groupSize: 5,
        originAnchorId: 'PLAZA_CENTRAL',
        bufferMinutes: 15,
      },
      1_000_000,
    ).snapshot;

    const openEast2005 = buildSessionId('music-video-booth-east', 1205);
    const directBook = applyFestivalCommand(
      state,
      {
        type: 'BOOK_SESSION',
        crewId: 'crew_five',
        sessionId: openEast2005,
      },
      1_000_100,
    );
    expect(directBook.ok).toBe(false);
    if (!directBook.ok) {
      expect(directBook.error).toContain('5 persoane');
      expect(directBook.error).toContain('4');
    }

    const standbyTry = applyFestivalCommand(
      state,
      {
        type: 'CREATE_STANDBY',
        crewId: 'crew_five',
        equivalenceGroup: 'video-booth',
      },
      1_000_200,
    );
    expect(standbyTry.ok).toBe(false);
    if (!standbyTry.ok) {
      expect(standbyTry.status).toBe(400);
      expect(standbyTry.error).toContain('nu despărțim grupul');
    }
  });

  it('packs two 2-person standby crews into 4 freed seats via 0/1 knapsack ahead of swaps (beating a 3-person crew)', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });

    // Three waiting crews all feasible for West 19:20 (sizes 3, 2, 2 -> 2 + 2 = 4 seats beats 3 seats!)
    for (const [id, size, ts] of [
      ['crew_k3', 3, 1_000_100],
      ['crew_k2_a', 2, 1_000_200],
      ['crew_k2_b', 2, 1_000_300],
    ] as const) {
      state = applyFestivalCommand(
        state,
        {
          type: 'UPSERT_CREW',
          crewId: id,
          name: id,
          groupSize: size,
          originAnchorId: 'PLAZA_CENTRAL',
          manualAvailableFromMin: 1145,
          bufferMinutes: 15,
        },
        ts,
      ).snapshot;

      state = applyFestivalCommand(
        state,
        {
          type: 'CREATE_STANDBY',
          crewId: id,
          equivalenceGroup: 'video-booth',
          earliestStartMin: 1160,
          latestEndMin: 1170, // specifically targeting 19:20–19:30
        },
        ts + 10,
      ).snapshot;
    }

    // Release West 19:20 (4 seats)
    const rel = applyFestivalCommand(
      state,
      {
        type: 'CANCEL_BOOKING',
        bookingId: 'bk_seed_west_1920',
        asStaff: true,
      },
      1_001_000,
    );
    expect(rel.ok).toBe(true);
    state = rel.snapshot;

    const pendingDirect = Object.values(state.swapEscrows).filter(
      (e) => e.status === 'PENDING' && e.kind === 'DIRECT_STANDBY',
    );
    expect(pendingDirect).toHaveLength(2);
    const matchedCrews = pendingDirect.map((e) => e.hops[0].crewId).sort();
    expect(matchedCrews).toEqual(['crew_k2_a', 'crew_k2_b']);
  });

  it('enforces walk-in priority: 4 walk-ins filling a freed West session yield 0 swap offers and 0 claimed redistribution visits', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });

    // Add a standby crew waiting for 19:50
    state = applyFestivalCommand(
      state,
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_standby_fan',
        name: 'Grupul Fan',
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
        crewId: 'crew_standby_fan',
        equivalenceGroup: 'video-booth',
      },
      1_000_200,
    ).snapshot;

    // Release West 19:20 -> creates pending 1-hop swap escrow
    state = applyFestivalCommand(
      state,
      {
        type: 'CANCEL_BOOKING',
        bookingId: 'bk_seed_west_1920',
        asStaff: true,
      },
      1_000_300,
    ).snapshot;
    expect(
      Object.values(state.swapEscrows).filter((e) => e.status === 'PENDING'),
    ).toHaveLength(1);

    // Physical walk-ins (4 people) arrive at the door of West 19:20 BEFORE escrow commits!
    const walkInRes = applyFestivalCommand(
      state,
      {
        type: 'ADD_WALK_INS',
        sessionId: buildSessionId('music-video-booth-west', 1160),
        partySize: 4,
      },
      1_000_400,
    );
    expect(walkInRes.ok).toBe(true);
    state = walkInRes.snapshot;

    // Pending swap escrow is withdrawn cleanly, Crew Plaza keeps East 19:50 CONFIRMED, and 0 swap seats are claimed!
    expect(
      Object.values(state.swapEscrows).filter((e) => e.status === 'PENDING'),
    ).toHaveLength(0);
    expect(state.bookings.bk_seed_east_1950.status).toBe('CONFIRMED');
    expect(state.bookings.bk_seed_east_1950.escrowLockId).toBeNull();
    expect(state.kpiSummary.walkInDirectSeats).toBe(4);
    expect(state.kpiSummary.recoveredByDynamicSwapSeats).toBe(0);
    expect(state.solverTraces[0].netSeatsRecovered).toBe(0);
  });

  it('executes a 1-hop cross-booth augmenting swap (East 19:50 -> West 19:20) and protects original bookings if concert moves 15m earlier mid-escrow', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145, // 19:05
    });

    // Crew B at Side Stage until 19:30, heading to TRAVIS WAVE (20:30 Main Stage, 15m buffer) joins Standby
    state = applyFestivalCommand(
      state,
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_fan_b',
        name: 'Grupul Andrei',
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
        crewId: 'crew_fan_b',
        equivalenceGroup: 'video-booth',
      },
      1_000_200,
    ).snapshot;

    // Staff cancels West 19:20 -> solver triggers 1-hop cross-booth swap:
    // Crew Plaza (East 19:50 -> West 19:20) + Grupul Andrei (-> East 19:50)
    state = applyFestivalCommand(
      state,
      {
        type: 'CANCEL_BOOKING',
        bookingId: 'bk_seed_west_1920',
        asStaff: true,
      },
      1_000_300,
    ).snapshot;

    const pending = Object.values(state.swapEscrows).filter(
      (e) => e.status === 'PENDING',
    );
    expect(pending).toHaveLength(1);
    const escrow = pending[0];
    expect(escrow.relocatingHopCount).toBe(1);
    expect(escrow.hops).toHaveLength(2);

    // Original booking bk_seed_east_1950 MUST stay CONFIRMED while locked in escrow!
    const origPlazaPassCode = state.bookings.bk_seed_east_1950.passCode;
    expect(state.bookings.bk_seed_east_1950.status).toBe('CONFIRMED');
    expect(state.bookings.bk_seed_east_1950.escrowLockId).toBe(escrow.id);

    // BREAK TEST BRANCH: Fork state and move TRAVIS WAVE 15m earlier (20:30 -> 20:15) mid-escrow!
    const forkedInvalidated = applyFestivalCommand(
      state,
      {
        type: 'SET_STAGE_OVERRIDE',
        kind: 'SET_TIME',
        setId: 'travis-wave',
        startMinutes: 1215, // 20:15 -> with 15m buffer target becomes 20:00, East 19:50–20:00 + 8m walk = 20:08 FAILS!
      },
      1_000_500,
    ).snapshot;

    expect(forkedInvalidated.swapEscrows[escrow.id].status).toBe(
      'INVALIDATED_BY_SCHEDULE',
    );
    expect(forkedInvalidated.bookings.bk_seed_east_1950.status).toBe(
      'CONFIRMED',
    );
    expect(forkedInvalidated.bookings.bk_seed_east_1950.passCode).toBe(
      origPlazaPassCode,
    );
    expect(forkedInvalidated.bookings.bk_seed_east_1950.escrowLockId).toBeNull();

    // HAPPY COMMIT BRANCH: Ambient Crew Plaza auto-responds after 4.5s, then human Grupul Andrei taps Accept!
    const afterAmbientTick = tickFestivalState(state, 1_005_500);
    expect(afterAmbientTick.mutated).toBe(true);
    state = afterAmbientTick.state;
    // Still PENDING because human crew_fan_b has not accepted yet!
    expect(state.swapEscrows[escrow.id].status).toBe('PENDING');
    expect(state.bookings.bk_seed_east_1950.status).toBe('CONFIRMED');

    const accepted = applyFestivalCommand(
      state,
      {
        type: 'RESPOND_ESCROW',
        escrowId: escrow.id,
        crewId: 'crew_fan_b',
        decision: 'ACCEPT',
      },
      1_006_000,
    );
    expect(accepted.ok).toBe(true);
    state = accepted.snapshot;

    expect(state.swapEscrows[escrow.id].status).toBe('COMMITTED');
    expect(state.bookings.bk_seed_east_1950.status).toBe('SUPERSEDED_BY_SWAP');
    expect(state.kpiSummary.recoveredByDynamicSwapSeats).toBe(4);

    const newFanBooking = Object.values(state.bookings).find(
      (b) => b.crewId === 'crew_fan_b' && b.status === 'CONFIRMED',
    );
    expect(newFanBooking).toBeDefined();
    expect(newFanBooking?.venueId).toBe('music-video-booth-east');
    expect(newFanBooking?.source).toBe('DYNAMIC_SWAP');
  });

  it('discovers a 2-hop augmenting relocation chain when 1-hop is temporally infeasible', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145, // 19:05
    });

    // VR Laser Arena has seeded bookings:
    // - 19:20 (bk_seed_vr_1920)
    // - 19:40 (bk_seed_vr_1940, crew_vr_hop1 free from 19:05 -> CAN move 19:40 -> 19:20)
    // - 20:00 (bk_seed_vr_2000, crew_vr_hop2 busy until 19:25 -> CANNOT make 19:20 cutoff 19:17, CAN move 20:00 -> 19:40!)
    // Now add Standby Crew 3 who is busy until 19:45 -> ONLY fits 20:00 (cutoff 19:57)!
    state = applyFestivalCommand(
      state,
      {
        type: 'UPSERT_CREW',
        crewId: 'crew_vr_standby3',
        name: 'Grupul Laser 3',
        groupSize: 6,
        originAnchorId: 'Side Stage',
        manualAvailableFromMin: 1185, // 19:45 -> +5m walk to VR (14,52 from 16,16 = hypot(2,36)/9 = 4m -> 19:49 <= 19:57!)
        mustSeeSetIds: ['azteca-ro'], // 21:50 Side Stage
        targetNextSetId: 'azteca-ro',
        bufferMinutes: 15,
      },
      1_000_100,
    ).snapshot;

    state = applyFestivalCommand(
      state,
      {
        type: 'CREATE_STANDBY',
        crewId: 'crew_vr_standby3',
        equivalenceGroup: 'vr-arena',
        earliestStartMin: 1160,
        latestEndMin: 1215, // 19:20 .. 20:15 window
      },
      1_000_200,
    ).snapshot;

    // Release VR 19:20 -> solver must prune 1-hop (20:00 -> 19:20) and discover the 2-hop chain!
    state = applyFestivalCommand(
      state,
      {
        type: 'CANCEL_BOOKING',
        bookingId: 'bk_seed_vr_1920',
        asStaff: true,
      },
      1_000_300,
    ).snapshot;

    const vrEscrow = Object.values(state.swapEscrows).find(
      (e) => e.status === 'PENDING' && e.equivalenceGroup === 'vr-arena',
    );
    expect(vrEscrow).toBeDefined();
    expect(vrEscrow?.relocatingHopCount).toBe(2);
    expect(vrEscrow?.hops).toHaveLength(3);
    expect(state.solverTraces[0].selectedChain?.hopCount).toBe(2);
    expect(
      state.solverTraces[0].prunedCandidates.some(
        (p) => p.crewId === 'crew_vr_hop2' && p.failureCode === 'CUTOFF_MISSED',
      ),
    ).toBe(true);
  });
});
