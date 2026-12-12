import http from 'node:http';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { getWalkMinutes, hhmmToMinutes, minutesToHHMM } from '../../src/shared/types';
import { createDatabase } from '../db';
import { expireDueOffers } from '../engine';
import { type ApiAppInstance, createApiApp } from '../index';
import { parseRomanianPlanFallback } from '../parser';

describe('SetRoute Backend Domain, Refinements #1-#6 & REST/SSE API', () => {
  let ctx: ApiAppInstance | null = null;

  function setupTestApp(): ApiAppInstance {
    const db = createDatabase(':memory:');
    ctx = createApiApp({ db, port: 3000, startTicker: false });
    return ctx;
  }

  afterEach(() => {
    if (ctx) {
      ctx.sseHub.stop();
      ctx.db.close();
      ctx = null;
    }
  });

  it('verifies symmetric walking graph edges, shortest-path closure, and HH:MM helpers', () => {
    expect(getWalkMinutes('Side Stage', 'West Booth')).toBe(8);
    expect(getWalkMinutes('West Booth', 'Side Stage')).toBe(8);
    expect(getWalkMinutes('Side Stage', 'East Booth')).toBe(5);
    expect(getWalkMinutes('Plaza', 'West Booth')).toBe(6);
    expect(getWalkMinutes('Plaza', 'East Booth')).toBe(7);
    expect(getWalkMinutes('East Booth', 'Main Stage')).toBe(8);
    expect(getWalkMinutes('West Booth', 'Main Stage')).toBe(6);
    expect(getWalkMinutes('Side Stage', 'Main Stage')).toBe(10);
    expect(getWalkMinutes('Plaza', 'Main Stage')).toBe(5);

    // Shortest-path closure
    expect(getWalkMinutes('Side Stage', 'Plaza')).toBe(12);
    expect(getWalkMinutes('Plaza', 'Side Stage')).toBe(12);
    expect(getWalkMinutes('West Booth', 'East Booth')).toBe(13);
    expect(getWalkMinutes('East Booth', 'West Booth')).toBe(13);
    expect(getWalkMinutes('Main Stage', 'Main Stage')).toBe(0);

    expect(hhmmToMinutes('19:05')).toBe(1145);
    expect(minutesToHHMM(1145)).toBe('19:05');
    expect(minutesToHHMM(1230)).toBe('20:30');
  });

  it('seeds 19:05 baseline cleanly with 8/8 booked, no walk_in_count column, and NULL onward fields on E892', async () => {
    const { app, db } = setupTestApp();

    // Verify Refinement #4: sessions table has NO walk_in_count column
    const columns = db
      .prepare('PRAGMA table_info(sessions)')
      .all() as Array<{ name: string }>;
    expect(columns.map((c) => c.name)).not.toContain('walk_in_count');

    const rootRes = await request(app).get('/');
    expect(rootRes.status).toBe(302);
    expect(rootRes.headers.location).toBe('/app');

    const netRes = await request(app).get('/api/network-info');
    expect(netRes.status).toBe(200);
    expect(netRes.body.lanOrigin).toMatch(/^http:\/\/[^:]+:3000$/);

    const stateRes = await request(app).get('/api/state');
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.festivalClock).toBe(1145);
    expect(stateRes.body.resetEpoch).toBe(1);
    expect(stateRes.body.kpis).toEqual({
      totalCapacity: 8,
      bookedPlaces: 8,
      verifiedAttendance: 0,
      walkInAttendance: 0,
      standbyRecoveredPlaces: 0,
      duplicateScansBlocked: 0,
    });

    // Verify Refinement #3: Andrew's E892 has NULL onward concert fields
    const passRes = await request(app).get('/api/passes/E892');
    expect(passRes.status).toBe(200);
    expect(passRes.body.booking.groupName).toBe('Grupul lui Andrew');
    expect(passRes.body.booking.currentZone).toBe('Plaza');
    expect(passRes.body.booking.flexible).toBe(true);
    expect(passRes.body.booking.onwardStage).toBeNull();
    expect(passRes.body.booking.onwardShowId).toBeNull();
    expect(passRes.body.booking.bufferMinutes).toBeNull();
    expect(passRes.body.onwardArrivalMinutes).toBeNull();
  });

  it('parses Romanian natural language plans including nullable onward concerts and rejects >4 capacity', async () => {
    const { app } = setupTestApp();

    // 1. Canonical Romanian fan prompt
    const parseRes = await request(app).post('/api/parse-plan').send({
      prompt:
        'Suntem patru. Stăm până la final la Side Stage și vrem să fim la Main cu 15 minute înainte de concertul de la 20:30.',
    });
    expect(parseRes.status).toBe(200);
    expect(parseRes.body.plan).toMatchObject({
      groupSize: 4,
      originZone: 'Side Stage',
      stayUntilEnd: true,
      stayUntilShowId: 'show_side',
      availableFrom: 1170,
      nextStage: 'Main Stage',
      nextShowId: 'show_main',
      nextShowTime: 1230,
      bufferMinutes: 15,
      targetArrival: 1215,
    });

    const [westEval, eastEval] = parseRes.body.evaluations;
    expect(westEval.eligible).toBe(false);
    expect(westEval.rejectionStep).toBe('CUTOFF');
    expect(westEval.explanationRo).toBe(
      'Plecați de la Side Stage la 19:30 + 8 min pe jos = ajungeți la 19:38 (după închiderea check-in-ului de la 19:17).',
    );

    expect(eastEval.eligible).toBe(true);
    expect(eastEval.isOpen).toBe(false);
    expect(eastEval.reserveMinutes).toBe(7);
    expect(eastEval.routeTimelineRo).toBe(
      '19:30 Side Stage -> 19:35 East Booth -> 20:00 Final -> 20:08 Main Stage, cu 7 min rezervă',
    );

    // 2. Refinement #5: Missing onward concert -> nullable onward fields, no Step 3 rejection
    const noConcertRes = await request(app).post('/api/parse-plan').send({
      prompt: 'Suntem trei în Plaza și vrem să filmăm un videoclip.',
    });
    expect(noConcertRes.status).toBe(200);
    expect(noConcertRes.body.plan.groupSize).toBe(3);
    expect(noConcertRes.body.plan.originZone).toBe('Plaza');
    expect(noConcertRes.body.plan.nextStage).toBeNull();
    expect(noConcertRes.body.plan.nextShowId).toBeNull();
    expect(noConcertRes.body.plan.nextShowTime).toBeNull();
    expect(noConcertRes.body.plan.targetArrival).toBeNull();
    expect(noConcertRes.body.evaluations[0].eligible).toBe(true);
    expect(noConcertRes.body.evaluations[0].stageArrival).toBeNull();
    expect(noConcertRes.body.evaluations[1].eligible).toBe(true);

    // Even if Main Stage moves to 20:05, a group with no onward concert remains eligible on East Booth
    const shows = (await request(app).get('/api/state')).body.shows;
    const fallbackPlan = parseRomanianPlanFallback(
      'Suntem 2 persoane la Side Stage fara concert.',
      shows,
      1145,
    );
    expect(fallbackPlan.nextStage).toBeNull();

    // 3. Capacity > 4 rejection (Step 1)
    const capRes = await request(app)
      .post('/api/evaluate')
      .send({
        plan: {
          groupName: 'Grup Mare',
          groupSize: 5,
          originZone: 'Plaza',
          stayUntilEnd: false,
          availableFrom: 1145,
          nextStage: null,
        },
      });
    expect(capRes.status).toBe(200);
    expect(capRes.body.evaluations[0].eligible).toBe(false);
    expect(capRes.body.evaluations[0].rejectionStep).toBe('CAPACITY');
    expect(capRes.body.evaluations[0].explanationRo).toBe(
      'Capacitate depășită: standul primește maximum 4 persoane simultan și nu despărțim grupul.',
    );
  });

  it('executes full 1-hop atomic swap with dual consent, E892 protection, 3/4 check-in, duplicate scan block, and resetEpoch', async () => {
    const { app } = setupTestApp();

    const parsed = await request(app).post('/api/parse-plan').send({
      prompt:
        'Suntem patru. Stăm până la final la Side Stage și vrem să fim la Main cu 15 minute înainte de concertul de la 20:30.',
    });

    // Edi joins standby
    const standbyRes = await request(app)
      .post('/api/standby')
      .send({ plan: parsed.body.plan });
    expect(standbyRes.status).toBe(201);
    const ediStandbyId = standbyRes.body.standbyRequest.id;
    expect(standbyRes.body.standbyRequest.status).toBe('WAITING');

    // Group C cancels W401 on west_1920 -> triggers PENDING ONE_HOP_SWAP with E892
    const cancelRes = await request(app).post('/api/bookings/booking_w401/cancel');
    expect(cancelRes.status).toBe(200);
    const pendingOffers = cancelRes.body.snapshot.swapOffers;
    expect(pendingOffers).toHaveLength(1);
    const offer = pendingOffers[0];
    expect(offer.kind).toBe('ONE_HOP_SWAP');
    expect(offer.status).toBe('PENDING');
    expect(offer.flexPassCode).toBe('E892');
    expect(offer.standbyRequestId).toBe(ediStandbyId);

    // E892 MUST still be ACTIVE and locked while offer is PENDING
    const e892Before = cancelRes.body.snapshot.bookings.find(
      (b: { passCode: string }) => b.passCode === 'E892',
    );
    expect(e892Before.status).toBe('ACTIVE');
    expect(e892Before.lockedByOfferId).toBe(offer.id);

    // Partial consent: FLEX accepts -> E892 remains ACTIVE until STANDBY also accepts
    const flexAcceptRes = await request(app)
      .post(`/api/offers/${offer.id}/respond`)
      .send({ actor: 'FLEX', accept: true });
    expect(flexAcceptRes.status).toBe(200);
    expect(flexAcceptRes.body.offer.status).toBe('PENDING');
    expect(flexAcceptRes.body.offer.flexAccepted).toBe(true);
    expect(flexAcceptRes.body.offer.standbyAccepted).toBe(false);
    const e892Mid = flexAcceptRes.body.snapshot.bookings.find(
      (b: { passCode: string }) => b.passCode === 'E892',
    );
    expect(e892Mid.status).toBe('ACTIVE');

    // Dual consent complete: STANDBY accepts -> atomic swap commits!
    const standbyAcceptRes = await request(app)
      .post(`/api/offers/${offer.id}/respond`)
      .send({ actor: 'STANDBY', accept: true });
    expect(standbyAcceptRes.status).toBe(200);
    const completedOffer = standbyAcceptRes.body.offer;
    expect(completedOffer.status).toBe('COMPLETED');
    expect(completedOffer.newFlexPassCode).toMatch(/^W\d{3}$/);
    expect(completedOffer.newStandbyPassCode).toMatch(/^E\d{3}$/);

    const postSwapSnap = standbyAcceptRes.body.snapshot;
    const e892After = postSwapSnap.bookings.find(
      (b: { passCode: string }) => b.passCode === 'E892',
    );
    expect(e892After.status).toBe('SWAPPED_OUT');
    expect(e892After.replacedByPassCode).toBe(completedOffer.newFlexPassCode);
    expect(e892After.lockedByOfferId).toBeNull();

    expect(postSwapSnap.kpis.bookedPlaces).toBe(8);
    expect(postSwapSnap.kpis.standbyRecoveredPlaces).toBe(4);
    expect(postSwapSnap.kpis.verifiedAttendance).toBe(0);

    // Advance clock to 19:14 and check in Andrew's new West Booth pass (4/4)
    await request(app).post('/api/ops/clock').send({ clockHHMM: '19:14' });
    const checkInAndrew = await request(app).post('/api/checkin').send({
      passCode: completedOffer.newFlexPassCode,
      presentCount: 4,
    });
    expect(checkInAndrew.status).toBe(200);
    expect(checkInAndrew.body.ok).toBe(true);
    expect(checkInAndrew.body.snapshot.kpis.verifiedAttendance).toBe(4);

    // Advance clock to 19:43 and check in Edi's new East Booth pass with 3 of 4 arriving
    await request(app).post('/api/ops/clock').send({ clockHHMM: '19:43' });
    const checkInEdi = await request(app).post('/api/checkin').send({
      passCode: completedOffer.newStandbyPassCode,
      presentCount: 3,
    });
    expect(checkInEdi.status).toBe(200);
    expect(checkInEdi.body.ok).toBe(true);
    expect(checkInEdi.body.booking.groupSize).toBe(4);
    expect(checkInEdi.body.booking.verifiedCount).toBe(3);
    expect(checkInEdi.body.snapshot.kpis.bookedPlaces).toBe(8);
    expect(checkInEdi.body.snapshot.kpis.verifiedAttendance).toBe(7);

    // Anti-duplicate idempotent scan check
    const dupRes = await request(app).post('/api/checkin').send({
      passCode: completedOffer.newStandbyPassCode,
      presentCount: 4,
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.ok).toBe(false);
    expect(dupRes.body.duplicate).toBe(true);
    expect(dupRes.body.messageRo).toBe(
      'Pass deja utilizat la 19:43! Prezența nu a fost dublată.',
    );
    expect(dupRes.body.snapshot.kpis.verifiedAttendance).toBe(7);
    expect(dupRes.body.snapshot.kpis.duplicateScansBlocked).toBe(1);

    // Refinement #2: 1-Click Hard Reset increments resetEpoch (1 -> 2) and restores 19:05
    const resetRes = await request(app).post('/api/ops/reset');
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.snapshot.resetEpoch).toBe(2);
    expect(resetRes.body.snapshot.festivalClock).toBe(1145);
    expect(resetRes.body.snapshot.kpis.bookedPlaces).toBe(8);
    expect(resetRes.body.snapshot.kpis.verifiedAttendance).toBe(0);
    expect(resetRes.body.snapshot.kpis.duplicateScansBlocked).toBe(0);
  });

  it('protects E892 and prevents loop-respawn on 1-click expiry, 120s timer expiry, and explicit decline', async () => {
    const { app, db } = setupTestApp();

    const createPendingSwap = async () => {
      const parsed = await request(app).post('/api/parse-plan').send({
        prompt:
          'Suntem patru. Stăm până la final la Side Stage și vrem să fim la Main cu 15 minute înainte de concertul de la 20:30.',
      });
      await request(app).post('/api/standby').send({ plan: parsed.body.plan });
      const res = await request(app).post('/api/bookings/booking_w401/cancel');
      return res.body.snapshot.swapOffers[0];
    };

    // A. Refinement #6: 1-Click Force Expiry (/api/ops/expire-offers)
    const offer1 = await createPendingSwap();
    expect(offer1.status).toBe('PENDING');
    const expireRes = await request(app).post('/api/ops/expire-offers');
    expect(expireRes.status).toBe(200);
    expect(expireRes.body.expiredCount).toBe(1);

    const expiredOffer = expireRes.body.snapshot.swapOffers[0];
    expect(expiredOffer.status).toBe('WITHDRAWN');
    expect(expiredOffer.resolutionCode).toBe('EXPIRED');
    expect(expiredOffer.explanationRo).toBe(
      'Timpul de confirmare (120s) a expirat. Rezervarea inițială E892 rămâne activă și protejată.',
    );

    const e892Unlocked = expireRes.body.snapshot.bookings.find(
      (b: { passCode: string }) => b.passCode === 'E892',
    );
    expect(e892Unlocked.status).toBe('ACTIVE');
    expect(e892Unlocked.lockedByOfferId).toBeNull();
    expect(expireRes.body.snapshot.standbyRequests[0].status).toBe('WAITING');

    // Triggering clock/show no-op must NOT loop-respawn the expired offer
    const clockCheck = await request(app).post('/api/ops/clock').send({ clockHHMM: '19:06' });
    expect(
      clockCheck.body.snapshot.swapOffers.filter(
        (o: { status: string }) => o.status === 'PENDING',
      ),
    ).toHaveLength(0);

    // B. Real 120s timestamp expiry
    await request(app).post('/api/ops/reset');
    const offer2 = await createPendingSwap();
    const count = expireDueOffers(db, offer2.expiresAtMs + 1);
    expect(count).toBe(1);

    // C. Explicit Decline by FLEX keeps E892 active and does not loop-respawn
    await request(app).post('/api/ops/reset');
    const offer3 = await createPendingSwap();
    const declineRes = await request(app)
      .post(`/api/offers/${offer3.id}/respond`)
      .send({ actor: 'FLEX', accept: false });
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.offer.status).toBe('DECLINED');
    expect(declineRes.body.offer.resolutionCode).toBe('DECLINED');
    expect(
      declineRes.body.snapshot.swapOffers.filter(
        (o: { status: string }) => o.status === 'PENDING',
      ),
    ).toHaveLength(0);
    const e892AfterDecline = declineRes.body.snapshot.bookings.find(
      (b: { passCode: string }) => b.passCode === 'E892',
    );
    expect(e892AfterDecline.status).toBe('ACTIVE');
    expect(e892AfterDecline.lockedByOfferId).toBeNull();
  });

  it('auto-withdraws PENDING swap offers on Judge schedule/clock conflicts (20:15 Main, 19:45 Side, 19:14 clock) and walk-ins', async () => {
    const { app } = setupTestApp();

    const setupPendingSwap = async () => {
      await request(app).post('/api/ops/reset');
      const parsed = await request(app).post('/api/parse-plan').send({
        prompt:
          'Suntem patru. Stăm până la final la Side Stage și vrem să fim la Main cu 15 minute înainte de concertul de la 20:30.',
      });
      await request(app).post('/api/standby').send({ plan: parsed.body.plan });
      await request(app).post('/api/bookings/booking_w401/cancel');
    };

    // 1. Main Stage moved to 20:15 -> target 20:00, East finishes 20:00 + 8 = 20:08 > 20:00 -> WITHDRAWN
    await setupPendingSwap();
    const mainShiftRes = await request(app)
      .post('/api/ops/shows')
      .send({ showId: 'show_main', timeHHMM: '20:15' });
    expect(mainShiftRes.status).toBe(200);
    const offerMain = mainShiftRes.body.snapshot.swapOffers[0];
    expect(offerMain.status).toBe('WITHDRAWN');
    expect(offerMain.resolutionCode).toBe('CONFLICT');
    expect(offerMain.explanationRo).toContain('20:08');
    expect(offerMain.explanationRo).toContain('20:00');
    expect(
      mainShiftRes.body.snapshot.bookings.find(
        (b: { passCode: string }) => b.passCode === 'E892',
      ).status,
    ).toBe('ACTIVE');

    // 2. Side Stage delayed to 19:45 -> 19:45 + 5 = 19:50 > 19:47 cutoff -> WITHDRAWN
    await setupPendingSwap();
    const sideShiftRes = await request(app)
      .post('/api/ops/shows')
      .send({ showId: 'show_side', timeHHMM: '19:45' });
    expect(sideShiftRes.status).toBe(200);
    const offerSide = sideShiftRes.body.snapshot.swapOffers[0];
    expect(offerSide.status).toBe('WITHDRAWN');
    expect(offerSide.resolutionCode).toBe('CONFLICT');
    expect(offerSide.explanationRo).toContain('19:50');
    expect(offerSide.explanationRo).toContain('19:47');

    // 3. Festival clock set to 19:14 while PENDING -> Andrew in Plaza: 19:14 + 6 = 19:20 > 19:17 cutoff -> WITHDRAWN
    await setupPendingSwap();
    const clockShiftRes = await request(app)
      .post('/api/ops/clock')
      .send({ clockHHMM: '19:14' });
    expect(clockShiftRes.status).toBe(200);
    const offerClock = clockShiftRes.body.snapshot.swapOffers[0];
    expect(offerClock.status).toBe('WITHDRAWN');
    expect(offerClock.resolutionCode).toBe('CONFLICT');
    expect(offerClock.explanationRo).toContain('19:20');
    expect(offerClock.explanationRo).toContain('19:17');

    // 4. Refinement #4: Single Canonical Walk-in Model withdraws pending swap and records 0 standbyRecoveredPlaces
    await setupPendingSwap();
    const walkInRes = await request(app)
      .post('/api/sessions/west_1920/walkin')
      .send({ partySize: 4 });
    expect(walkInRes.status).toBe(201);
    expect(walkInRes.body.booking.source).toBe('WALK_IN');
    expect(walkInRes.body.booking.status).toBe('CHECKED_IN');
    expect(walkInRes.body.booking.verifiedCount).toBe(4);
    expect(walkInRes.body.snapshot.kpis.bookedPlaces).toBe(8);
    expect(walkInRes.body.snapshot.kpis.verifiedAttendance).toBe(4);
    expect(walkInRes.body.snapshot.kpis.walkInAttendance).toBe(4);
    expect(walkInRes.body.snapshot.kpis.standbyRecoveredPlaces).toBe(0);

    const offerWalkIn = walkInRes.body.snapshot.swapOffers[0];
    expect(offerWalkIn.status).toBe('WITHDRAWN');
    expect(offerWalkIn.resolutionCode).toBe('WALK_IN');
    const e892Safe = walkInRes.body.snapshot.bookings.find(
      (b: { passCode: string }) => b.passCode === 'E892',
    );
    expect(e892Safe.status).toBe('ACTIVE');
    expect(e892Safe.lockedByOfferId).toBeNull();

    // 5. Pass PATCH disabling flexible while PENDING auto-withdraws swap and keeps E892 active
    await setupPendingSwap();
    const patchRes = await request(app)
      .patch('/api/passes/E892')
      .send({ flexible: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.booking.status).toBe('ACTIVE');
    expect(patchRes.body.booking.flexible).toBe(false);
    expect(patchRes.body.booking.lockedByOfferId).toBeNull();
    expect(patchRes.body.latestResolvedOffer.status).toBe('WITHDRAWN');
    expect(patchRes.body.latestResolvedOffer.resolutionCode).toBe('CONFLICT');

    // 6. Direct FIFO standby match (DIRECT_STANDBY) when waiting group can make west_1920 directly
    await request(app).post('/api/ops/reset');
    const directStandbyJoin = await request(app)
      .post('/api/standby')
      .send({
        plan: {
          groupName: 'Trio Plaza',
          groupSize: 3,
          originZone: 'Plaza',
          stayUntilEnd: false,
          availableFrom: 1145,
          nextStage: null,
        },
      });
    expect(directStandbyJoin.status).toBe(201);
    const cancelWestForDirect = await request(app).post('/api/bookings/booking_w401/cancel');
    const directOffer = cancelWestForDirect.body.snapshot.swapOffers[0];
    expect(directOffer.kind).toBe('DIRECT_STANDBY');
    expect(directOffer.status).toBe('PENDING');

    const acceptDirect = await request(app)
      .post(`/api/offers/${directOffer.id}/respond`)
      .send({ actor: 'STANDBY', accept: true });
    expect(acceptDirect.status).toBe(200);
    expect(acceptDirect.body.offer.status).toBe('COMPLETED');
    expect(acceptDirect.body.offer.newStandbyPassCode).toMatch(/^W\d{3}$/);
    expect(acceptDirect.body.snapshot.kpis.standbyRecoveredPlaces).toBe(3);
  });

  it('streams real-time SSE snapshot events over GET /api/events when mutations occur', async () => {
    const { app } = setupTestApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      server.close();
      throw new Error('Failed to bind ephemeral test port');
    }

    const receivedClocks: number[] = [];

    try {
      await new Promise<void>((resolve, reject) => {
        const req = http.get(
          `http://127.0.0.1:${addr.port}/api/events`,
          (res) => {
            expect(res.headers['content-type']).toContain('text/event-stream');
            let buffer = '';
            res.setEncoding('utf8');
            res.on('data', (chunk: string) => {
              buffer += chunk;
              const frames = buffer.split('\n\n');
              buffer = frames.pop() ?? '';

              for (const frame of frames) {
                const dataLine = frame
                  .split('\n')
                  .find((line) => line.startsWith('data: '));
                if (dataLine) {
                  const snap = JSON.parse(dataLine.slice(6)) as { festivalClock: number };
                  receivedClocks.push(snap.festivalClock);

                  if (receivedClocks.length === 1) {
                    // Trigger a clock mutation over HTTP and verify SSE pushes updated snapshot
                    void request(app)
                      .post('/api/ops/clock')
                      .send({ clockHHMM: '19:14' })
                      .catch(reject);
                  } else if (receivedClocks.length >= 2) {
                    req.destroy();
                    resolve();
                  }
                }
              }
            });
          },
        );
        req.on('error', (err) => {
          if (receivedClocks.length >= 2) {
            resolve();
          } else {
            reject(err);
          }
        });
      });

      expect(receivedClocks).toEqual([1145, 1154]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
