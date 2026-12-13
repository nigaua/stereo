import { describe, expect, it } from 'vitest';
import {
  parseFestivalHHMMToMinutes,
  formatFestivalMinutes,
} from '../../data/mockVenues';
import {
  addVenueSlotInState,
  bookSlotDirectInState,
  cancelActiveRouteInState,
  cancelSlotBookingInState,
  createActiveRouteInState,
  createInitialWorldState,
  evaluateSlotFeasibility,
  joinSlotStandbyInState,
  mintUniquePassCode,
  occupySlotWalkInState,
  PASS_CODE_ALPHABET,
  patchVenueInState,
  projectSnapshot,
  rerouteActiveRouteInState,
  resetWorldState,
  respondToSwapOfferInState,
  updateSlotBookingInState,
  verifyCheckInInState,
} from '../festivalEngine';
import { evaluateSmartRerouteSuggestions } from '../../utils/routeCalculator';

describe('Step 4 — Multi-Client Isolation, Unique Pass Codes, Smart Reroute & Organic 1-Hop Swap', () => {
  it('enforces Cold Start with zero live venues/slots and mints collision-free 4-char unambiguous pass codes', () => {
    const state = createInitialWorldState(1000);
    expect(state.venues.every((v) => !v.isLive && v.slots.length === 0)).toBe(true);

    const minted = new Set<string>();
    for (let i = 0; i < 250; i++) {
      const code = mintUniquePassCode(state.issuedPassCodes);
      expect(code).toHaveLength(4);
      for (const ch of code) {
        expect(PASS_CODE_ALPHABET.includes(ch)).toBe(true);
      }
      expect(minted.has(code)).toBe(false);
      minted.add(code);
    }

    // Resetting preserves issuedPassCodes so no code ever collides across resets
    const afterReset = resetWorldState(state, 2000);
    expect(afterReset.venues.every((v) => !v.isLive)).toBe(true);
    expect(afterReset.issuedPassCodes).toHaveLength(250);
  });

  it('parses post-midnight festival hours (00:00–03:00) chronologically after 23:59 without new Date() dependency', () => {
    expect(parseFestivalHHMMToMinutes('16:00')).toBe(960);
    expect(parseFestivalHHMMToMinutes('19:20')).toBe(1160);
    expect(parseFestivalHHMMToMinutes('23:45')).toBe(1425);
    expect(parseFestivalHHMMToMinutes('00:30')).toBe(1470);
    expect(parseFestivalHHMMToMinutes('02:45')).toBe(1605);
    expect(formatFestivalMinutes(1470)).toBe('00:30');
    expect(parseFestivalHHMMToMinutes('10:00')).toBeNull();
  });

  it('handles continuous multi-stop routes, self-queue exclusion, atomic Smart Reroute, and old-code invalidation', () => {
    const state = createInitialWorldState(1000);
    patchVenueInState(
      state,
      'smash-burger-lab',
      {
        isLive: true,
        serviceMode: 'PARALLEL_STATIONS',
        activeStations: 1,
        groupOrderTogether: true,
        physicalQueue: 1,
        serviceMinutes: 3,
        dwellMinutes: 12,
      },
      1100,
    );
    patchVenueInState(
      state,
      'taco-cartel',
      {
        isLive: true,
        serviceMode: 'PARALLEL_STATIONS',
        activeStations: 3,
        groupOrderTogether: true,
        physicalQueue: 0,
        serviceMinutes: 2,
        dwellMinutes: 8,
      },
      1200,
    );

    const created = createActiveRouteInState(
      state,
      {
        clientId: 'cli_fan_1',
        groupSize: 4,
        stopVenueIds: ['smash-burger-lab'],
        originId: 'ENTRY_QR',
        nextStage: 'Main Stage',
        usableBudgetMinutes: 35,
      },
      1300,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const burger = state.venues.find((v) => v.id === 'smash-burger-lab')!;
    expect(burger.virtualQueue).toBe(4);

    // Must NOT trigger Smart Reroute against our own +4 virtualQueue!
    const snapBeforeSurge = projectSnapshot(state, { kind: 'client', clientId: 'cli_fan_1' }, 1400);
    expect(
      evaluateSmartRerouteSuggestions({
        activeRoutes: snapBeforeSurge.myRoutes,
        venues: snapBeforeSurge.venues,
      }),
    ).toHaveLength(0);

    // Another client MUST NOT see cli_fan_1's route or be able to reroute/cancel it
    const otherSnap = projectSnapshot(state, { kind: 'client', clientId: 'cli_fan_2' }, 1400);
    expect(otherSnap.myRoutes).toHaveLength(0);
    const forbidden = rerouteActiveRouteInState(
      state,
      created.route.passCode,
      {
        clientId: 'cli_fan_2',
        oldVenueId: 'smash-burger-lab',
        newVenueId: 'taco-cartel',
      },
      1450,
    );
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.status).toBe(403);

    // Now physical queue surges at Smash Burger Lab -> Smart Reroute suggests Taco Cartel!
    patchVenueInState(state, 'smash-burger-lab', { physicalQueue: 15 }, 1500);
    const snapAfterSurge = projectSnapshot(state, { kind: 'client', clientId: 'cli_fan_1' }, 1500);
    const suggestions = evaluateSmartRerouteSuggestions({
      activeRoutes: snapAfterSurge.myRoutes,
      venues: snapAfterSurge.venues,
    });
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].oldVenue.id).toBe('smash-burger-lab');
    expect(suggestions[0].newVenue.id).toBe('taco-cartel');

    // Execute atomic reroute -> virtualQueue shifts, fresh unique pass code minted!
    const rerouted = rerouteActiveRouteInState(
      state,
      created.route.passCode,
      {
        clientId: 'cli_fan_1',
        oldVenueId: 'smash-burger-lab',
        newVenueId: 'taco-cartel',
      },
      1600,
    );
    expect(rerouted.ok).toBe(true);
    if (!rerouted.ok) return;
    expect(rerouted.route.passCode).not.toBe(created.route.passCode);
    expect(state.venues.find((v) => v.id === 'smash-burger-lab')!.virtualQueue).toBe(0);
    expect(state.venues.find((v) => v.id === 'taco-cartel')!.virtualQueue).toBe(4);

    // Old pass code must be rejected with HTTP 400
    const oldCheckIn = verifyCheckInInState(
      state,
      { venueId: 'smash-burger-lab', passCode: created.route.passCode, presentCount: 4 },
      1700,
    );
    expect(oldCheckIn.ok).toBe(false);
    if (!oldCheckIn.ok) expect(oldCheckIn.status).toBe(400);

    // New pass code checks in cleanly with partial headcount (3/4), decrements virtualQueue, blocks duplicate (409)!
    const okCheckIn = verifyCheckInInState(
      state,
      { venueId: 'taco-cartel', passCode: rerouted.route.passCode, presentCount: 3 },
      1800,
    );
    expect(okCheckIn.ok).toBe(true);
    expect(state.venues.find((v) => v.id === 'taco-cartel')!.virtualQueue).toBe(0);
    expect(state.venues.find((v) => v.id === 'taco-cartel')!.kpis.verifiedAttendance).toBe(3);

    const dupCheckIn = verifyCheckInInState(
      state,
      { venueId: 'taco-cartel', passCode: rerouted.route.passCode, presentCount: 3 },
      1900,
    );
    expect(dupCheckIn.ok).toBe(false);
    if (!dupCheckIn.ok) expect(dupCheckIn.status).toBe(409);
    expect(state.venues.find((v) => v.id === 'taco-cartel')!.kpis.duplicateScansBlocked).toBe(1);
    expect(state.venues.find((v) => v.id === 'taco-cartel')!.kpis.verifiedAttendance).toBe(3);
  });

  it('executes a full organic 1-hop dual-consent swap between two isolated clients with strict booking protection & anti-duplicate check-in', () => {
    const state = createInitialWorldState(1000);
    patchVenueInState(
      state,
      'music-video-booth',
      {
        isLive: true,
        serviceMode: 'TIME_SLOTS',
        slotCapacity: 4,
        slotDurationMinutes: 10,
      },
      1100,
    );

    const s1920Res = addVenueSlotInState(
      state,
      'music-video-booth',
      { startHHMM: '19:20', capacity: 4, durationMinutes: 10 },
      1200,
    );
    const s1950Res = addVenueSlotInState(
      state,
      'music-video-booth',
      { startHHMM: '19:50', capacity: 4, durationMinutes: 10 },
      1250,
    );
    expect(s1920Res.ok && s1950Res.ok).toBe(true);
    if (!s1920Res.ok || !s1950Res.ok) return;

    const slot1920 = s1920Res.slot;
    const slot1950 = s1950Res.slot;
    expect(slot1920.cutoffHHMM).toBe('19:17');
    expect(slot1950.cutoffHHMM).toBe('19:47');

    // Manager fills 19:20 with a Walk-in group
    const walkInRes = occupySlotWalkInState(state, 'music-video-booth', slot1920.id, 4, 1300);
    expect(walkInRes.ok).toBe(true);
    if (!walkInRes.ok) return;

    // Client A (at Intrarea QR from 16:00) books 19:50 and opts into openToEarlier
    const bkARes = bookSlotDirectInState(
      state,
      {
        clientId: 'cli_phone_A',
        venueId: 'music-video-booth',
        slotId: slot1950.id,
        groupSize: 4,
        currentZone: 'ENTRY_QR',
        availableFromMinutes: 960,
        nextStage: null,
        targetStageArrivalMinutes: null,
        openToEarlier: true,
      },
      1400,
    );
    expect(bkARes.ok).toBe(true);
    if (!bkARes.ok) return;
    const oldCodeA = bkARes.booking.passCode;

    // Client B (at Side Stage until 19:30, wants Main Stage by 20:15) cannot make 19:20, fits 19:50 -> joins Standby
    const mvb = state.venues.find((v) => v.id === 'music-video-booth')!;
    const evalB1920 = evaluateSlotFeasibility(
      {
        groupSize: 4,
        originZone: 'Side Stage',
        availableFromMinutes: 1170, // 19:30
        nextStage: 'Main Stage',
        targetStageArrivalMinutes: 1215, // 20:15
      },
      mvb,
      slot1920,
    );
    expect(evalB1920.feasible).toBe(false);

    const stbBRes = joinSlotStandbyInState(
      state,
      {
        clientId: 'cli_phone_B',
        venueId: 'music-video-booth',
        groupSize: 4,
        originZone: 'Side Stage',
        availableFromMinutes: 1170,
        nextStage: 'Main Stage',
        targetStageArrivalMinutes: 1215,
      },
      1500,
    );
    expect(stbBRes.ok).toBe(true);
    if (!stbBRes.ok) return;
    expect(stbBRes.triggeredOffers).toHaveLength(0);

    // Staff cancels 19:20 Walk-in (No-Show) -> organic 1-hop swap offer fires ONLY for cli_phone_A & cli_phone_B!
    const cancelRes = cancelSlotBookingInState(
      state,
      walkInRes.booking.id,
      { role: 'staff' },
      1600,
    );
    expect(cancelRes.ok).toBe(true);
    if (!cancelRes.ok) return;
    expect(cancelRes.triggeredOffers).toHaveLength(1);
    const offer = cancelRes.triggeredOffers[0];
    expect(offer.kind).toBe('ONE_HOP_SWAP');
    expect(offer.flexClientId).toBe('cli_phone_A');
    expect(offer.standbyClientId).toBe('cli_phone_B');

    // Privacy isolation & strict lock protection while PENDING
    const snapA = projectSnapshot(state, { kind: 'client', clientId: 'cli_phone_A' }, 1650);
    const snapB = projectSnapshot(state, { kind: 'client', clientId: 'cli_phone_B' }, 1650);
    const snapC = projectSnapshot(state, { kind: 'client', clientId: 'cli_phone_C' }, 1650);
    expect(snapA.myOffers).toHaveLength(1);
    expect(snapB.myOffers).toHaveLength(1);
    expect(snapC.myOffers).toHaveLength(0);
    expect(snapA.mySlotBookings[0].passCode).toBe(oldCodeA);
    expect(snapA.mySlotBookings[0].status).toBe('ACTIVE');
    expect(snapA.lockedSwapSlotIds).toContain(slot1950.id);

    // Client A accepts first -> waiting for Client B
    const respA = respondToSwapOfferInState(
      state,
      offer.id,
      { clientId: 'cli_phone_A', accept: true },
      1700,
    );
    expect(respA.ok).toBe(true);
    if (!respA.ok) return;
    expect(respA.committed).toBe(false);

    // Client B accepts second -> ATOMIC COMMIT minting TWO brand-new unique codes!
    const respB = respondToSwapOfferInState(
      state,
      offer.id,
      { clientId: 'cli_phone_B', accept: true },
      1800,
    );
    expect(respB.ok).toBe(true);
    if (!respB.ok) return;
    expect(respB.committed).toBe(true);
    expect(respB.offer.committedFlexPassCode).toBeTruthy();
    expect(respB.offer.committedStandbyPassCode).toBeTruthy();
    expect(respB.offer.committedFlexPassCode).not.toBe(oldCodeA);
    expect(respB.offer.committedStandbyPassCode).not.toBe(oldCodeA);
    expect(respB.offer.committedFlexPassCode).not.toBe(respB.offer.committedStandbyPassCode);

    expect(mvb.kpis.standbySwapRecovered).toBe(4);

    // Old code A is invalidated (HTTP 400)
    const oldScan = verifyCheckInInState(
      state,
      { venueId: 'music-video-booth', passCode: oldCodeA, presentCount: 4 },
      1900,
    );
    expect(oldScan.ok).toBe(false);
    if (!oldScan.ok) expect(oldScan.status).toBe(400);

    // New code B checks in with 3 of 4 friends present; duplicate scan returns 409!
    const codeB = respB.offer.committedStandbyPassCode!;
    const scanB1 = verifyCheckInInState(
      state,
      { venueId: 'music-video-booth', passCode: codeB, presentCount: 3 },
      2000,
    );
    expect(scanB1.ok).toBe(true);
    expect(mvb.kpis.verifiedAttendance).toBe(3);

    const scanB2 = verifyCheckInInState(
      state,
      { venueId: 'music-video-booth', passCode: codeB, presentCount: 3 },
      2100,
    );
    expect(scanB2.ok).toBe(false);
    if (!scanB2.ok) expect(scanB2.status).toBe(409);
    expect(mvb.kpis.duplicateScansBlocked).toBe(1);
    expect(mvb.kpis.verifiedAttendance).toBe(3);
  });

  it('withdraws a pending swap safely if Walk-in takes S_open and never loops on a declined pair', () => {
    const state = createInitialWorldState(1000);
    patchVenueInState(
      state,
      'music-video-booth',
      { isLive: true, serviceMode: 'TIME_SLOTS', slotCapacity: 4, slotDurationMinutes: 10 },
      1100,
    );
    const s1 = addVenueSlotInState(state, 'music-video-booth', { startHHMM: '19:20' }, 1200);
    const s2 = addVenueSlotInState(state, 'music-video-booth', { startHHMM: '19:50' }, 1250);
    if (!s1.ok || !s2.ok) return;

    const bkFlex = bookSlotDirectInState(
      state,
      {
        clientId: 'cli_A',
        venueId: 'music-video-booth',
        slotId: s2.slot.id,
        groupSize: 2,
        currentZone: 'ENTRY_QR',
        availableFromMinutes: 960,
        nextStage: null,
        targetStageArrivalMinutes: null,
        openToEarlier: false,
      },
      1300,
    );
    if (!bkFlex.ok) return;

    // Standby joins while 19:20 is open but unreachable for Standby -> no offer yet because flex is false
    const stb = joinSlotStandbyInState(
      state,
      {
        clientId: 'cli_B',
        venueId: 'music-video-booth',
        groupSize: 2,
        originZone: 'Side Stage',
        availableFromMinutes: 1170,
        nextStage: 'Main Stage',
        targetStageArrivalMinutes: 1215,
      },
      1400,
    );
    expect(stb.ok).toBe(true);

    // Turning ON openToEarlier triggers 1-hop swap organically!
    updateSlotBookingInState(
      state,
      bkFlex.booking.id,
      { clientId: 'cli_A', openToEarlier: true },
      1500,
    );
    expect(state.swapOffers.filter((o) => o.status === 'PENDING')).toHaveLength(1);

    // Walk-in takes 19:20 -> pending swap is WITHDRAWN, cli_A stays untouched on 19:50, cli_B returns to WAITING!
    const walkIn = occupySlotWalkInState(state, 'music-video-booth', s1.slot.id, 4, 1600);
    expect(walkIn.ok).toBe(true);
    expect(state.swapOffers[0].status).toBe('WITHDRAWN');
    expect(bkFlex.booking.status).toBe('ACTIVE');
    expect(state.standbyRequests[0].status).toBe('WAITING');

    // Cancel Walk-in -> swap triggers again; cli_A declines -> stays DECLINED and does NOT respawn!
    if (!walkIn.ok) return;
    cancelSlotBookingInState(state, walkIn.booking.id, { role: 'staff' }, 1700);
    const secondOffer = state.swapOffers.find((o) => o.status === 'PENDING');
    expect(secondOffer).toBeDefined();
    if (!secondOffer) return;

    respondToSwapOfferInState(
      state,
      secondOffer.id,
      { clientId: 'cli_A', accept: false },
      1800,
    );
    expect(secondOffer.status).toBe('DECLINED');
    expect(state.swapOffers.filter((o) => o.status === 'PENDING')).toHaveLength(0);
    expect(bkFlex.booking.status).toBe('ACTIVE');

    // Cancel route releases virtualQueue cleanly
    patchVenueInState(state, 'taco-cartel', { isLive: true }, 1850);
    const rt = createActiveRouteInState(
      state,
      {
        clientId: 'cli_C',
        groupSize: 3,
        stopVenueIds: ['taco-cartel'],
        originId: 'ENTRY_QR',
        nextStage: null,
        usableBudgetMinutes: null,
      },
      1900,
    );
    expect(rt.ok).toBe(true);
    if (!rt.ok) return;
    expect(state.venues.find((v) => v.id === 'taco-cartel')!.virtualQueue).toBe(3);
    cancelActiveRouteInState(state, rt.route.passCode, 'cli_C', 1950);
    expect(state.venues.find((v) => v.id === 'taco-cartel')!.virtualQueue).toBe(0);
  });
});
