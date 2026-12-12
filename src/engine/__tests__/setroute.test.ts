import { describe, expect, it } from 'vitest';
import { createInitialFestivalState, parseHHMM } from '@/data/festivalMapGeo';
import {
  cancelExistingBooking,
  computeSponsorMetrics,
  fillWithWalkIns,
  joinStandbyQueue,
  respondToSwapOffer,
  updateShowSchedule,
  updateVenueTelemetry,
  verifyPassCheckIn,
} from '@/engine/redistributionEngine';
import { parseRomanianItineraryFallback } from '@/engine/romanianParser';
import { evaluateAllOptionsForGroup } from '@/engine/routingSolver';

describe('SetRoute Core Engine & Judge Verification Suite', () => {
  it('parses the Romanian opening pitch request accurately', () => {
    const state = createInitialFestivalState('pitch-1905');
    const parsed = parseRomanianItineraryFallback(
      'Suntem patru. Stăm până la final la Side Stage și vrem să fim la Main cu 15 minute înainte de concertul de la 20:30. Vrem la stand video.',
      state,
    );

    expect(parsed.groupSize).toBe(4);
    expect(parsed.currentZoneId).toBe('solaris-side');
    expect(parsed.stayUntilShowEnd).toBe(true);
    expect(parsed.freeFromMinutes).toBe(parseHHMM('19:30'));
    expect(parsed.nextShowId).toBe('show-main-headliner');
    expect(parsed.arrivalBufferMinutes).toBe(15);
    expect(parsed.preferredCategory).toBe('booth');
  });

  it('completes the 19:05 two-group voluntary swap atomically and verifies check-ins without duplicate inflation', () => {
    let state = createInitialFestivalState('pitch-1905');
    const edi = state.groups.find((g) => g.id === 'group-edi')!;

    // 1. At 19:05, West 19:20 is incompatible for Edi (arrives 19:38 > 19:17 cutoff); East 19:50 fits timing but is full.
    const options = evaluateAllOptionsForGroup(state, edi);
    const westOpt = options.find((o) => o.slotId === 'slot-west-1920')!;
    const eastOpt = options.find((o) => o.slotId === 'slot-east-1950')!;
    expect(westOpt.availability).toBe('incompatible');
    expect(eastOpt.availability).toBe('timing-fits-but-full');
    expect(eastOpt.arrivalAtNextStageMinutes).toBe(parseHHMM('20:08'));
    expect(eastOpt.marginMinutes).toBe(7);

    // 2. Edi joins standby for East / paired video booths
    state = joinStandbyQueue(state, 'group-edi', 'venue-booth-east');
    expect(state.standbyRequests).toHaveLength(1);

    // 3. Operator cancels Group C's West 19:20 booking -> triggers 2-way voluntary offer
    state = cancelExistingBooking(state, 'booking-group-c-west', 'Andrew (Operator)');
    const offer = state.offers.find((o) => o.status === 'pending')!;
    expect(offer).toBeDefined();
    expect(offer.kind).toBe('two-group-swap');
    expect(offer.moverGroupId).toBe('group-andrew');
    expect(offer.standbyGroupId).toBe('group-edi');

    // 4. Before both accept, Andrew's original East pass SR-1950 remains active!
    state = respondToSwapOffer(state, offer.id, 'mover', true);
    expect(
      state.bookings.find((b) => b.id === 'booking-andrew-east')?.status,
    ).toBe('active');

    // 5. Edi accepts -> atomic swap commits both passes together!
    state = respondToSwapOffer(state, offer.id, 'standby', true);
    expect(
      state.bookings.find((b) => b.id === 'booking-andrew-east')?.status,
    ).toBe('cancelled');

    const activeBoothBookings = state.bookings.filter(
      (b) => b.status === 'active' && b.slotId,
    );
    expect(activeBoothBookings).toHaveLength(2);
    const andrewNew = activeBoothBookings.find((b) => b.groupId === 'group-andrew')!;
    const ediNew = activeBoothBookings.find((b) => b.groupId === 'group-edi')!;
    expect(andrewNew.slotId).toBe('slot-west-1920');
    expect(ediNew.slotId).toBe('slot-east-1950');

    // 6. Check in 4 at West and 3 of 4 at East, then repeat scan -> duplicate rejected!
    const firstScan = verifyPassCheckIn(state, andrewNew.passCode, 4);
    expect(firstScan.accepted).toBe(true);
    state = firstScan.state;

    const secondScan = verifyPassCheckIn(state, ediNew.passCode, 3);
    expect(secondScan.accepted).toBe(true);
    state = secondScan.state;

    const repeatScan = verifyPassCheckIn(state, ediNew.passCode, 4);
    expect(repeatScan.accepted).toBe(false);
    expect(repeatScan.duplicate).toBe(true);
    state = repeatScan.state;

    const metrics = computeSponsorMetrics(state);
    expect(metrics.totalBookedPlaces).toBe(8);
    expect(metrics.verifiedVisits).toBe(7); // 4 + 3 actual attendees
    expect(metrics.duplicateScansBlocked).toBe(1);
  });

  it("passes The Judge's Test: moving Main Stage concert to 20:15 withdraws the offer and keeps Andrew's booking safe", () => {
    let state = createInitialFestivalState('pitch-1905');
    state = joinStandbyQueue(state, 'group-edi', 'venue-booth-east');
    state = cancelExistingBooking(state, 'booking-group-c-west', 'Operator');

    const pendingOffer = state.offers.find((o) => o.status === 'pending')!;
    expect(pendingOffer).toBeDefined();

    // Judge moves Main Stage concert from 20:30 to 20:15 (target arrival 20:00, Edi reaches Main at 20:08)
    state = updateShowSchedule(state, 'show-main-headliner', {
      startMinutes: parseHHMM('20:15'),
    });

    const updatedOffer = state.offers.find((o) => o.id === pendingOffer.id)!;
    expect(updatedOffer.status).toBe('withdrawn-schedule-conflict');
    expect(
      state.bookings.find((b) => b.id === 'booking-andrew-east')?.status,
    ).toBe('active');
  });

  it('handles Side Stage +15m delay, 4 walk-ins filling West directly, 5-person group capacity limit, and dynamic restaurant queues', () => {
    // A) 4 walk-ins fill West directly -> withdraws swap, claims 0 extra swap visits
    let state = createInitialFestivalState('pitch-1905');
    state = joinStandbyQueue(state, 'group-edi', 'venue-booth-east');
    state = cancelExistingBooking(state, 'booking-group-c-west', 'Operator');
    state = fillWithWalkIns(state, 'venue-booth-west', 4, 'slot-west-1920');
    expect(state.offers[0].status).toBe('withdrawn-schedule-conflict');
    expect(computeSponsorMetrics(state).standbyRecoveredBooked).toBe(0);

    // B) Side Stage runs 15m late -> Edi leaves at 19:45, reaches East at 19:50 > 19:47 cutoff
    let delayedState = createInitialFestivalState('pitch-1905');
    delayedState = updateShowSchedule(delayedState, 'show-side-sunset', {
      delayMinutes: 15,
    });
    const ediDelayedOpts = evaluateAllOptionsForGroup(
      delayedState,
      delayedState.groups.find((g) => g.id === 'group-edi')!,
    );
    expect(
      ediDelayedOpts.find((o) => o.slotId === 'slot-east-1950')?.availability,
    ).toBe('incompatible');

    // C) Dynamic restaurant queue controlled from Organizer Dashboard recalculates eligibility
    let foodState = createInitialFestivalState('pitch-1905');
    const foodGroup = {
      ...foodState.groups[0],
      preferredCategory: 'restaurant' as const,
      size: 4,
    };
    const fastBurgerEval = evaluateAllOptionsForGroup(foodState, foodGroup).find(
      (o) => o.venueId === 'venue-ember-burgers',
    )!;
    expect(fastBurgerEval.availability).toBe('bookable-now');

    // Organizer sets Ember Burgers queue to 35 minutes -> now misses 20:15 target at Main Stage!
    foodState = updateVenueTelemetry(foodState, 'venue-ember-burgers', {
      queueWaitMinutes: 35,
    });
    const slowBurgerEval = evaluateAllOptionsForGroup(foodState, foodGroup).find(
      (o) => o.venueId === 'venue-ember-burgers',
    )!;
    expect(slowBurgerEval.availability).toBe('incompatible');

    // D) 5 people requesting 4-person booth stays together and explains capacity limit
    const groupOfFive = { ...state.groups[0], size: 5 };
    const fiveOpts = evaluateAllOptionsForGroup(state, groupOfFive);
    expect(fiveOpts.every((o) => o.availability === 'incompatible')).toBe(true);
  });
});
