import { describe, expect, it } from 'vitest';
import { applyFestivalCommand } from '../domain/reducer.js';
import { createDefaultLiveFestivalState } from '../domain/seed.js';

describe('Pass Code Check-In Verification & Anti-Duplicate Idempotency', () => {
  it('records partial arrival (3 of 4 arriving) strictly separately from 4 booked seats and blocks repeat scans with HTTP 409', () => {
    let state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });

    const targetBooking = state.bookings.bk_seed_west_1920;
    expect(targetBooking.partySize).toBe(4);
    const initialBookedTotal = state.kpiSummary.totalBookedSeats;

    // 3 of 4 friends arrive physically at the booth
    const firstScan = applyFestivalCommand(
      state,
      {
        type: 'VERIFY_CHECK_IN',
        passCode: targetBooking.passCode,
        verifiedArrivedCount: 3,
      },
      1_001_000,
    );

    expect(firstScan.ok).toBe(true);
    if (!firstScan.ok) return;
    state = firstScan.snapshot;

    expect(firstScan.checkIn?.bookedPartySize).toBe(4);
    expect(firstScan.checkIn?.verifiedArrivedCount).toBe(3);

    // Booked seats remain 4 on the booking; verified attendance is strictly 3!
    expect(state.kpiSummary.totalBookedSeats).toBe(initialBookedTotal);
    expect(state.kpiSummary.verifiedArrivedHeadcount).toBe(3);

    // Repeat scan of the exact same passCode (or 4-char suffix) must be rejected with 409 without inflating attendance!
    const suffix = targetBooking.passCode.split('-').pop()!;
    const duplicateScan = applyFestivalCommand(
      state,
      {
        type: 'VERIFY_CHECK_IN',
        passCode: suffix,
        verifiedArrivedCount: 4,
      },
      1_002_000,
    );

    expect(duplicateScan.ok).toBe(false);
    if (!duplicateScan.ok) {
      expect(duplicateScan.status).toBe(409);
    }
    state = duplicateScan.snapshot;

    expect(state.kpiSummary.verifiedArrivedHeadcount).toBe(3);
    expect(state.kpiSummary.duplicateScansBlocked).toBe(1);
  });

  it('rejects arriving headcount greater than booked partySize or <= 0', () => {
    const state = createDefaultLiveFestivalState(1_000_000, {
      forceAnchorMinutes: 1145,
    });
    const targetBooking = state.bookings.bk_seed_east_1950; // partySize 4

    const overScan = applyFestivalCommand(
      state,
      {
        type: 'VERIFY_CHECK_IN',
        passCode: targetBooking.passCode,
        verifiedArrivedCount: 5,
      },
      1_001_000,
    );
    expect(overScan.ok).toBe(false);
    if (!overScan.ok) expect(overScan.status).toBe(400);

    const zeroScan = applyFestivalCommand(
      state,
      {
        type: 'VERIFY_CHECK_IN',
        passCode: targetBooking.passCode,
        verifiedArrivedCount: 0,
      },
      1_001_100,
    );
    expect(zeroScan.ok).toBe(false);
    if (!zeroScan.ok) expect(zeroScan.status).toBe(400);
  });
});
