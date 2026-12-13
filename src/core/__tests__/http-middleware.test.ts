import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createLiveVenuesMiddleware } from '../../../viteLiveVenuesPlugin.js';
import type {
  FestivalCommandResult,
  FestivalStateSnapshot,
} from '../domain/types.js';

describe('HTTP & SSE Live Festival Middleware End-to-End Integration', () => {
  let server: http.Server | null = null;
  let stopMiddleware: (() => void) | null = null;

  afterEach(async () => {
    stopMiddleware?.();
    stopMiddleware = null;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  async function startTestServer(): Promise<string> {
    const { middleware, stop } = createLiveVenuesMiddleware();
    stopMiddleware = stop;
    server = http.createServer((req, res) => {
      middleware(req, res, () => {
        res.statusCode = 404;
        res.end('Not found');
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as AddressInfo;
    return `http://127.0.0.1:${addr.port}`;
  }

  it('serves GET /api/festival, SSE /api/festival/stream, POST /api/agent, and POST /api/festival/command end-to-end', async () => {
    const baseUrl = await startTestServer();

    // Reset to deterministic live prime-time 19:05 so cached disk state never interferes
    const resetRes = await fetch(`${baseUrl}/api/festival/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'RESET_LIVE_FESTIVAL' }),
    });
    expect(resetRes.status).toBe(200);

    const clkRes = await fetch(`${baseUrl}/api/festival/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'SET_CLOCK',
        mode: 'FESTIVAL_ANCHOR',
        setFestivalMinutes: 1145,
      }),
    });
    expect(clkRes.status).toBe(200);

    // 1. GET /api/festival
    const getRes = await fetch(`${baseUrl}/api/festival`);
    expect(getRes.status).toBe(200);
    const initialSnap = (await getRes.json()) as FestivalStateSnapshot;
    expect(initialSnap.venues).toHaveLength(14);
    expect(initialSnap.venues.every((v) => v.isLive)).toBe(true);
    expect(initialSnap.effectiveClockHHMM).toBe('19:05');

    // 2. Verify SSE stream emits initial `event: festival_state` frame
    const abortCtrl = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/festival/stream`, {
      signal: abortCtrl.signal,
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    const reader = sseRes.body!.getReader();
    let sseBuffer = '';
    for (let i = 0; i < 6; i++) {
      const chunk = await reader.read();
      if (chunk.done) break;
      sseBuffer += new TextDecoder().decode(chunk.value);
      if (sseBuffer.includes('event: festival_state')) break;
    }
    abortCtrl.abort();
    expect(sseBuffer).toContain('event: festival_state');

    // 3. POST /api/agent — fan natural-language plan
    const agentRes = await fetch(`${baseUrl}/api/agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        crewId: 'crew_http_e2e',
        message:
          'Suntem 4 prieteni la Side Stage până la 19:30, vrem Video Booth și apoi Travis Wave pe Main Stage cu 15 min înainte.',
      }),
    });
    expect(agentRes.status).toBe(200);
    const agentData = (await agentRes.json()) as {
      replyText: string;
      snapshot: FestivalStateSnapshot;
    };
    expect(agentData.replyText.length).toBeGreaterThan(15);
    expect(agentData.snapshot.crews.crew_http_e2e.groupSize).toBe(4);

    // 4. Staff releases West 19:20 -> triggers 1-hop cross-booth swap escrow
    const releaseRes = await fetch(`${baseUrl}/api/festival/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'CANCEL_BOOKING',
        bookingId: 'bk_seed_west_1920',
        asStaff: true,
      }),
    });
    const releaseData = (await releaseRes.json()) as FestivalCommandResult;
    expect(releaseData.ok).toBe(true);
    const escrow = Object.values(releaseData.snapshot.swapEscrows).find(
      (e) => e.status === 'PENDING',
    );
    expect(escrow).toBeDefined();

    // Both parties accept -> atomic swap commit!
    for (const hop of escrow!.hops) {
      const acc = await fetch(`${baseUrl}/api/festival/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'RESPOND_ESCROW',
          escrowId: escrow!.id,
          crewId: hop.crewId,
          decision: 'ACCEPT',
        }),
      });
      expect(acc.status).toBe(200);
    }

    // 5. Check-in with 3 of 4 arriving -> verified = 3, booked = 4; repeat scan -> 409!
    const afterCommitSnap = (await (
      await fetch(`${baseUrl}/api/festival`)
    ).json()) as FestivalStateSnapshot;
    const fanBooking = Object.values(afterCommitSnap.bookings).find(
      (b) => b.crewId === 'crew_http_e2e' && b.status === 'CONFIRMED',
    );
    expect(fanBooking).toBeDefined();

    const chk1 = await fetch(`${baseUrl}/api/festival/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'VERIFY_CHECK_IN',
        passCode: fanBooking!.passCode,
        verifiedArrivedCount: 3,
      }),
    });
    expect(chk1.status).toBe(200);
    const chk1Data = (await chk1.json()) as FestivalCommandResult;
    expect(chk1Data.snapshot.kpiSummary.verifiedArrivedHeadcount).toBe(3);
    expect(chk1Data.snapshot.kpiSummary.recoveredByDynamicSwapSeats).toBe(4);

    const chk2Dup = await fetch(`${baseUrl}/api/festival/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'VERIFY_CHECK_IN',
        passCode: fanBooking!.passCode,
        verifiedArrivedCount: 3,
      }),
    });
    expect(chk2Dup.status).toBe(409);
  });
});
