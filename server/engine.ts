import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  type ActivitySession,
  type BookingRecord,
  type BookingSource,
  type BookingStatus,
  type BoothZone,
  type CheckInResponse,
  type FestivalSnapshot,
  type FestivalShow,
  type FestivalZone,
  type GroupPlanInput,
  type PassDetailResponse,
  type SessionEvaluation,
  type SponsorKpis,
  type StandbyRequestRecord,
  type StandbyStatus,
  type SwapOfferKind,
  type SwapOfferRecord,
  type SwapOfferStatus,
  type SwapResolutionCode,
  getWalkMinutes,
  hhmmToMinutes,
  minutesToHHMM,
} from '../src/shared/types';
import { resetToInitialSeed } from './db';
import { normalizeGroupPlanInput } from './parser';
import { isValidFestivalZone } from './walkingGraph';

export const OFFER_TTL_MS = 120_000;

export class DomainError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.name = 'DomainError';
    this.statusCode = statusCode;
  }
}

interface SystemStateRow {
  id: number;
  festival_clock: number;
  reset_epoch: number;
  duplicate_scans_blocked: number;
  updated_at_ms: number;
}

interface ShowRow {
  id: string;
  stage: 'Side Stage' | 'Main Stage';
  title: string;
  kind: 'END' | 'START';
  time_minutes: number;
}

interface SessionRow {
  id: string;
  booth_zone: BoothZone;
  title: string;
  start_time: number;
  end_time: number;
  cutoff_time: number;
  capacity: number;
}

interface BookingRow {
  id: string;
  session_id: string;
  group_name: string;
  group_size: number;
  pass_code: string;
  current_zone: FestivalZone;
  flexible: number;
  status: BookingStatus;
  source: BookingSource;
  verified_count: number | null;
  checked_in_at: number | null;
  replaced_by_pass_code: string | null;
  onward_stage: FestivalZone | null;
  onward_show_id: string | null;
  buffer_minutes: number | null;
  created_at_clock: number;
  locked_by_offer_id: string | null;
}

interface StandbyRow {
  rowid?: number;
  id: string;
  group_name: string;
  group_size: number;
  origin_zone: FestivalZone;
  stay_until_end: number;
  stay_until_show_id: string | null;
  available_from: number;
  next_stage: FestivalZone | null;
  next_show_id: string | null;
  next_show_time: number | null;
  buffer_minutes: number;
  target_arrival: number | null;
  status: StandbyStatus;
  assigned_pass_code: string | null;
  created_at_clock: number;
  created_at_ms: number;
}

interface SwapOfferRow {
  id: string;
  kind: SwapOfferKind;
  status: SwapOfferStatus;
  resolution_code: SwapResolutionCode;
  opened_session_id: string;
  target_session_id: string;
  flex_booking_id: string | null;
  flex_pass_code: string | null;
  flex_group_name: string | null;
  standby_request_id: string;
  standby_group_name: string;
  offer_a_text_ro: string | null;
  offer_b_text_ro: string;
  flex_accepted: number;
  standby_accepted: number;
  expires_at_ms: number;
  explanation_ro: string | null;
  new_flex_pass_code: string | null;
  new_standby_pass_code: string | null;
  created_at_clock: number;
  created_at_ms: number;
}

function mapShowRow(row: ShowRow): FestivalShow {
  return {
    id: row.id,
    stage: row.stage,
    title: row.title,
    kind: row.kind,
    timeMinutes: row.time_minutes,
  };
}

function mapSessionRow(row: SessionRow): ActivitySession {
  return {
    id: row.id,
    boothZone: row.booth_zone,
    title: row.title,
    startTime: row.start_time,
    endTime: row.end_time,
    cutoffTime: row.cutoff_time,
    capacity: row.capacity,
  };
}

function mapBookingRow(row: BookingRow): BookingRecord {
  return {
    id: row.id,
    sessionId: row.session_id,
    groupName: row.group_name,
    groupSize: row.group_size,
    passCode: row.pass_code,
    currentZone: row.current_zone,
    flexible: Boolean(row.flexible),
    status: row.status,
    source: row.source,
    verifiedCount: row.verified_count,
    checkedInAt: row.checked_in_at,
    replacedByPassCode: row.replaced_by_pass_code,
    onwardStage: row.onward_stage,
    onwardShowId: row.onward_show_id,
    bufferMinutes: row.buffer_minutes,
    createdAtClock: row.created_at_clock,
    lockedByOfferId: row.locked_by_offer_id,
  };
}

function mapOfferRow(row: SwapOfferRow): SwapOfferRecord {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    resolutionCode: row.resolution_code,
    openedSessionId: row.opened_session_id,
    targetSessionId: row.target_session_id,
    flexBookingId: row.flex_booking_id,
    flexPassCode: row.flex_pass_code,
    flexGroupName: row.flex_group_name,
    standbyRequestId: row.standby_request_id,
    standbyGroupName: row.standby_group_name,
    offerATextRo: row.offer_a_text_ro,
    offerBTextRo: row.offer_b_text_ro,
    flexAccepted: Boolean(row.flex_accepted),
    standbyAccepted: Boolean(row.standby_accepted),
    expiresAtMs: row.expires_at_ms,
    explanationRo: row.explanation_ro,
    newFlexPassCode: row.new_flex_pass_code,
    newStandbyPassCode: row.new_standby_pass_code,
    createdAtClock: row.created_at_clock,
    createdAtMs: row.created_at_ms,
  };
}

function standbyRowToPlan(row: StandbyRow): GroupPlanInput {
  return {
    groupName: row.group_name,
    groupSize: row.group_size,
    originZone: row.origin_zone,
    stayUntilEnd: Boolean(row.stay_until_end),
    stayUntilShowId: row.stay_until_show_id,
    availableFrom: row.available_from,
    nextStage: row.next_stage,
    nextShowId: row.next_show_id,
    nextShowTime: row.next_show_time,
    bufferMinutes: row.buffer_minutes,
    targetArrival: row.target_arrival,
  };
}

function getSystemState(db: Database.Database): SystemStateRow {
  const row = db
    .prepare('SELECT * FROM system_state WHERE id = 1')
    .get() as SystemStateRow | undefined;
  if (!row) {
    throw new Error('System state missing in SQLite database');
  }
  return row;
}

function getShows(db: Database.Database): FestivalShow[] {
  const rows = db
    .prepare('SELECT * FROM shows ORDER BY time_minutes ASC, id ASC')
    .all() as ShowRow[];
  return rows.map(mapShowRow);
}

function getSessions(db: Database.Database): ActivitySession[] {
  const rows = db
    .prepare('SELECT * FROM sessions ORDER BY start_time ASC, id ASC')
    .all() as SessionRow[];
  return rows.map(mapSessionRow);
}

function getBookings(db: Database.Database): BookingRecord[] {
  const rows = db
    .prepare('SELECT * FROM bookings ORDER BY created_at_clock ASC, rowid ASC')
    .all() as BookingRow[];
  return rows.map(mapBookingRow);
}

function getBookedPlacesForSession(bookings: BookingRecord[], sessionId: string): number {
  let sum = 0;
  for (const b of bookings) {
    if (b.sessionId === sessionId && (b.status === 'ACTIVE' || b.status === 'CHECKED_IN')) {
      sum += b.groupSize;
    }
  }
  return sum;
}

export function generateUniquePassCode(db: Database.Database, boothZone: BoothZone): string {
  const prefix = boothZone === 'West Booth' ? 'W' : 'E';
  const existsStmt = db.prepare('SELECT 1 FROM bookings WHERE UPPER(pass_code) = UPPER(?)');

  for (let attempt = 0; attempt < 900; attempt++) {
    const digits = String(100 + crypto.randomInt(900));
    const candidate = `${prefix}${digits}`;
    if (!existsStmt.get(candidate)) {
      return candidate;
    }
  }

  for (let n = 100; n <= 999; n++) {
    const candidate = `${prefix}${n}`;
    if (!existsStmt.get(candidate)) {
      return candidate;
    }
  }

  throw new Error(`Unable to allocate unique 4-char pass code for ${boothZone}`);
}

export function evaluateSession(
  plan: GroupPlanInput,
  session: ActivitySession,
  context: {
    festivalClock: number;
    shows: FestivalShow[];
    bookedPlaces: number;
  },
): SessionEvaluation {
  const { festivalClock, shows, bookedPlaces } = context;

  let effectiveAvailableFrom = plan.availableFrom;
  if (plan.stayUntilEnd && plan.stayUntilShowId) {
    const linkedEndShow = shows.find((s) => s.id === plan.stayUntilShowId);
    if (linkedEndShow) {
      effectiveAvailableFrom = linkedEndShow.timeMinutes;
    }
  }

  const departTime = Math.max(festivalClock, effectiveAvailableFrom);
  const walkToBooth = getWalkMinutes(plan.originZone, session.boothZone);
  const boothArrival = departTime + walkToBooth;
  const cutoff = session.startTime - 3;

  let resolvedNextShowStart: number | null = plan.nextShowTime;
  if (plan.nextShowId) {
    const linkedNextShow = shows.find((s) => s.id === plan.nextShowId);
    if (linkedNextShow) {
      resolvedNextShowStart = linkedNextShow.timeMinutes;
    }
  }

  const hasOnwardConcert = plan.nextStage !== null && resolvedNextShowStart !== null;
  const walkToStage = hasOnwardConcert
    ? getWalkMinutes(session.boothZone, plan.nextStage!)
    : null;
  const stageArrival = hasOnwardConcert ? session.endTime + walkToStage! : null;
  const targetArrival = hasOnwardConcert ? resolvedNextShowStart! - plan.bufferMinutes : null;
  const reserveMinutes =
    hasOnwardConcert && targetArrival !== null && stageArrival !== null
      ? targetArrival - stageArrival
      : null;

  const remainingPlaces = Math.max(0, session.capacity - bookedPlaces);
  const hasCapacityForGroup = remainingPlaces >= plan.groupSize;

  const buildTimeline = (eligibleRoute: boolean): string => {
    const base = `${minutesToHHMM(departTime)} ${plan.originZone} -> ${minutesToHHMM(boothArrival)} ${session.boothZone} -> ${minutesToHHMM(session.endTime)} Final`;
    if (!hasOnwardConcert) {
      return base;
    }
    if (eligibleRoute && reserveMinutes !== null && reserveMinutes >= 0) {
      return `${base} -> ${minutesToHHMM(stageArrival!)} ${plan.nextStage}, cu ${reserveMinutes} min rezervă`;
    }
    return `${base} -> ${minutesToHHMM(stageArrival!)} ${plan.nextStage} (țintă ${minutesToHHMM(targetArrival!)})`;
  };

  // Step 1: Capacity check
  if (plan.groupSize > 4 || plan.groupSize > session.capacity) {
    return {
      sessionId: session.id,
      boothZone: session.boothZone,
      sessionTitle: session.title,
      startTime: session.startTime,
      endTime: session.endTime,
      cutoffTime: cutoff,
      eligible: false,
      rejectionStep: 'CAPACITY',
      isOpen: false,
      bookedPlaces,
      remainingPlaces,
      capacity: session.capacity,
      departTime,
      walkToBooth,
      boothArrival,
      walkToStage,
      stageArrival,
      targetArrival,
      reserveMinutes,
      explanationRo:
        'Capacitate depășită: standul primește maximum 4 persoane simultan și nu despărțim grupul.',
      routeTimelineRo: buildTimeline(false),
    };
  }

  // Step 2: Booth arrival & check-in cutoff
  if (boothArrival > cutoff) {
    return {
      sessionId: session.id,
      boothZone: session.boothZone,
      sessionTitle: session.title,
      startTime: session.startTime,
      endTime: session.endTime,
      cutoffTime: cutoff,
      eligible: false,
      rejectionStep: 'CUTOFF',
      isOpen: false,
      bookedPlaces,
      remainingPlaces,
      capacity: session.capacity,
      departTime,
      walkToBooth,
      boothArrival,
      walkToStage,
      stageArrival,
      targetArrival,
      reserveMinutes,
      explanationRo: `Plecați de la ${plan.originZone} la ${minutesToHHMM(departTime)} + ${walkToBooth} min pe jos = ajungeți la ${minutesToHHMM(boothArrival)} (după închiderea check-in-ului de la ${minutesToHHMM(cutoff)}).`,
      routeTimelineRo: buildTimeline(false),
    };
  }

  // Step 3: Onward concert check (ONLY when nextStage !== null and resolvedNextShowStart !== null)
  if (hasOnwardConcert && stageArrival! > targetArrival!) {
    return {
      sessionId: session.id,
      boothZone: session.boothZone,
      sessionTitle: session.title,
      startTime: session.startTime,
      endTime: session.endTime,
      cutoffTime: cutoff,
      eligible: false,
      rejectionStep: 'CONCERT',
      isOpen: false,
      bookedPlaces,
      remainingPlaces,
      capacity: session.capacity,
      departTime,
      walkToBooth,
      boothArrival,
      walkToStage,
      stageArrival,
      targetArrival,
      reserveMinutes,
      explanationRo: `Terminați la ${minutesToHHMM(session.endTime)} + ${walkToStage} min pe jos = ajungeți la ${plan.nextStage} la ${minutesToHHMM(stageArrival!)}, după ținta voastră de ${minutesToHHMM(targetArrival!)}.`,
      routeTimelineRo: buildTimeline(false),
    };
  }

  // Step 4: Eligible
  const routeTimelineRo = buildTimeline(true);
  let explanationRo: string;
  if (hasOnwardConcert) {
    explanationRo = hasCapacityForGroup
      ? `Ajungeți la ${session.boothZone} la ${minutesToHHMM(boothArrival)} (check-in până la ${minutesToHHMM(cutoff)}) și la ${plan.nextStage} la ${minutesToHHMM(stageArrival!)}, cu ${reserveMinutes} min rezervă înainte de ținta ${minutesToHHMM(targetArrival!)}. Loc disponibil (${remainingPlaces}/${session.capacity} libere).`
      : `Traseu eligibil: ajungeți la ${session.boothZone} la ${minutesToHHMM(boothArrival)} (check-in până la ${minutesToHHMM(cutoff)}) și la ${plan.nextStage} la ${minutesToHHMM(stageArrival!)}, cu ${reserveMinutes} min rezervă. Sesiunea este momentan ocupată (${bookedPlaces}/${session.capacity}).`;
  } else {
    explanationRo = hasCapacityForGroup
      ? `Ajungeți la ${session.boothZone} la ${minutesToHHMM(boothArrival)} (${walkToBooth} min pe jos de la ${plan.originZone}, check-in până la ${minutesToHHMM(cutoff)}). Loc disponibil (${remainingPlaces}/${session.capacity} libere).`
      : `Traseu eligibil: ajungeți la ${session.boothZone} la ${minutesToHHMM(boothArrival)} (${walkToBooth} min pe jos de la ${plan.originZone}, check-in până la ${minutesToHHMM(cutoff)}). Sesiunea este momentan ocupată (${bookedPlaces}/${session.capacity}).`;
  }

  return {
    sessionId: session.id,
    boothZone: session.boothZone,
    sessionTitle: session.title,
    startTime: session.startTime,
    endTime: session.endTime,
    cutoffTime: cutoff,
    eligible: true,
    rejectionStep: null,
    isOpen: hasCapacityForGroup,
    bookedPlaces,
    remainingPlaces,
    capacity: session.capacity,
    departTime,
    walkToBooth,
    boothArrival,
    walkToStage,
    stageArrival,
    targetArrival,
    reserveMinutes,
    explanationRo,
    routeTimelineRo,
  };
}

export function evaluateAllSessions(
  db: Database.Database,
  partialPlan: Partial<GroupPlanInput>,
): { plan: GroupPlanInput; evaluations: SessionEvaluation[] } {
  const state = getSystemState(db);
  const shows = getShows(db);
  const sessions = getSessions(db);
  const bookings = getBookings(db);
  const plan = normalizeGroupPlanInput(partialPlan, shows, state.festival_clock);

  const evaluations = sessions.map((session) =>
    evaluateSession(plan, session, {
      festivalClock: state.festival_clock,
      shows,
      bookedPlaces: getBookedPlacesForSession(bookings, session.id),
    }),
  );

  return { plan, evaluations };
}

function checkFlexBookingEligibilityForSession(
  flexBooking: BookingRecord,
  openSession: ActivitySession,
  festivalClock: number,
  shows: FestivalShow[],
): { ok: true; walkMinutes: number; arrivalMinutes: number } | { ok: false; reasonRo: string } {
  const walkMinutes = getWalkMinutes(flexBooking.currentZone, openSession.boothZone);
  const arrivalMinutes = festivalClock + walkMinutes;
  const cutoff = openSession.startTime - 3;

  if (arrivalMinutes > cutoff) {
    return {
      ok: false,
      reasonRo: `De la ${flexBooking.currentZone} la ${minutesToHHMM(festivalClock)} + ${walkMinutes} min pe jos = ${flexBooking.groupName} ar ajunge la ${openSession.boothZone} la ${minutesToHHMM(arrivalMinutes)} (după închiderea check-in-ului de la ${minutesToHHMM(cutoff)}).`,
    };
  }

  if (flexBooking.onwardStage !== null && flexBooking.onwardShowId !== null) {
    const show = shows.find((s) => s.id === flexBooking.onwardShowId);
    if (show) {
      const w2 = getWalkMinutes(openSession.boothZone, flexBooking.onwardStage);
      const stageArrival = openSession.endTime + w2;
      const target = show.timeMinutes - (flexBooking.bufferMinutes ?? 0);
      if (stageArrival > target) {
        return {
          ok: false,
          reasonRo: `${flexBooking.groupName} ar termina la ${minutesToHHMM(openSession.endTime)} + ${w2} min pe jos = ${minutesToHHMM(stageArrival)}, după ținta de ${minutesToHHMM(target)} la ${flexBooking.onwardStage}.`,
        };
      }
    }
  }

  return { ok: true, walkMinutes, arrivalMinutes };
}

function withdrawOfferInternal(
  db: Database.Database,
  offer: SwapOfferRow,
  status: 'WITHDRAWN' | 'DECLINED',
  resolutionCode: Exclude<SwapResolutionCode, 'COMPLETED' | null>,
  explanationRo: string,
): void {
  db.prepare(`
    UPDATE swap_offers
    SET status = ?,
        resolution_code = ?,
        explanation_ro = ?
    WHERE id = ?
  `).run(status, resolutionCode, explanationRo, offer.id);

  if (offer.flex_booking_id) {
    db.prepare(`
      UPDATE bookings
      SET locked_by_offer_id = NULL
      WHERE id = ? AND locked_by_offer_id = ?
    `).run(offer.flex_booking_id, offer.id);
  }

  db.prepare(`
    UPDATE standby_requests
    SET status = 'WAITING'
    WHERE id = ? AND status = 'OFFERED'
  `).run(offer.standby_request_id);
}

export function expireDueOffers(db: Database.Database, nowMs: number = Date.now()): number {
  const tx = db.transaction(() => {
    const dueOffers = db
      .prepare(`
        SELECT * FROM swap_offers
        WHERE status = 'PENDING' AND expires_at_ms <= ?
        ORDER BY created_at_ms ASC
      `)
      .all(nowMs) as SwapOfferRow[];

    for (const offer of dueOffers) {
      const explanationRo = offer.flex_pass_code
        ? `Timpul de confirmare (120s) a expirat. Rezervarea inițială ${offer.flex_pass_code} rămâne activă și protejată.`
        : 'Timpul de confirmare (120s) a expirat. Cererea de standby revine în așteptare.';
      withdrawOfferInternal(db, offer, 'WITHDRAWN', 'EXPIRED', explanationRo);
    }

    return dueOffers.length;
  });

  return tx();
}

export function expireAllPendingOffers(db: Database.Database): number {
  const tx = db.transaction(() => {
    const pendingOffers = db
      .prepare(`
        SELECT * FROM swap_offers
        WHERE status = 'PENDING'
        ORDER BY created_at_ms ASC
      `)
      .all() as SwapOfferRow[];

    for (const offer of pendingOffers) {
      const explanationRo = offer.flex_pass_code
        ? `Timpul de confirmare (120s) a expirat. Rezervarea inițială ${offer.flex_pass_code} rămâne activă și protejată.`
        : 'Timpul de confirmare (120s) a expirat. Cererea de standby revine în așteptare.';
      withdrawOfferInternal(db, offer, 'WITHDRAWN', 'EXPIRED', explanationRo);
    }

    return pendingOffers.length;
  });

  return tx();
}

export function revalidatePendingOffers(db: Database.Database, nowMs: number = Date.now()): number {
  const tx = db.transaction(() => {
    let changed = expireDueOffers(db, nowMs);

    const state = getSystemState(db);
    const shows = getShows(db);
    const sessions = getSessions(db);
    const bookings = getBookings(db);
    const sessionMap = new Map(sessions.map((s) => [s.id, s]));
    const bookingMap = new Map(bookings.map((b) => [b.id, b]));

    const pendingOffers = db
      .prepare(`SELECT * FROM swap_offers WHERE status = 'PENDING' ORDER BY created_at_ms ASC`)
      .all() as SwapOfferRow[];

    for (const offer of pendingOffers) {
      const openSession = sessionMap.get(offer.opened_session_id);
      const targetSession = sessionMap.get(offer.target_session_id);
      const standbyRow = db
        .prepare('SELECT * FROM standby_requests WHERE id = ?')
        .get(offer.standby_request_id) as StandbyRow | undefined;

      if (!openSession || !targetSession || !standbyRow || standbyRow.status === 'CANCELLED') {
        withdrawOfferInternal(
          db,
          offer,
          'WITHDRAWN',
          'CONFLICT',
          'Oferta nu mai este validă deoarece una dintre cereri s-a modificat.',
        );
        changed++;
        continue;
      }

      const openRemaining =
        openSession.capacity - getBookedPlacesForSession(bookings, openSession.id);

      if (offer.kind === 'ONE_HOP_SWAP') {
        const flexBooking = offer.flex_booking_id
          ? bookingMap.get(offer.flex_booking_id)
          : undefined;

        if (!flexBooking || flexBooking.status !== 'ACTIVE') {
          withdrawOfferInternal(
            db,
            offer,
            'WITHDRAWN',
            'CONFLICT',
            'Oferta a fost retrasă deoarece rezervarea flexibilă nu mai este activă.',
          );
          changed++;
          continue;
        }

        if (!flexBooking.flexible) {
          withdrawOfferInternal(
            db,
            offer,
            'WITHDRAWN',
            'CONFLICT',
            `Oferta a fost retrasă deoarece ${flexBooking.groupName} (${flexBooking.passCode}) a dezactivat opțiunea de mutare mai devreme. Rezervarea ${flexBooking.passCode} rămâne activă și protejată pe ${targetSession.boothZone} (${minutesToHHMM(targetSession.startTime)}).`,
          );
          changed++;
          continue;
        }

        if (openRemaining < flexBooking.groupSize) {
          withdrawOfferInternal(
            db,
            offer,
            'WITHDRAWN',
            'WALK_IN',
            `Oferta a fost retrasă deoarece locurile de la ${openSession.boothZone} (${minutesToHHMM(openSession.startTime)}) nu mai sunt disponibile. Rezervarea ${flexBooking.passCode} rămâne activă și protejată.`,
          );
          changed++;
          continue;
        }

        const flexCheck = checkFlexBookingEligibilityForSession(
          flexBooking,
          openSession,
          state.festival_clock,
          shows,
        );
        if (!flexCheck.ok) {
          withdrawOfferInternal(
            db,
            offer,
            'WITHDRAWN',
            'CONFLICT',
            `Oferta a fost retrasă automat: ${flexCheck.reasonRo} Rezervarea ${flexBooking.passCode} rămâne activă și protejată pe ${targetSession.boothZone} (${minutesToHHMM(targetSession.startTime)}).`,
          );
          changed++;
          continue;
        }

        const bookedOnTargetWithoutFlex = Math.max(
          0,
          getBookedPlacesForSession(bookings, targetSession.id) - flexBooking.groupSize,
        );
        const standbyPlan = normalizeGroupPlanInput(
          standbyRowToPlan(standbyRow),
          shows,
          state.festival_clock,
        );
        const standbyEval = evaluateSession(standbyPlan, targetSession, {
          festivalClock: state.festival_clock,
          shows,
          bookedPlaces: bookedOnTargetWithoutFlex,
        });

        if (!standbyEval.eligible || !standbyEval.isOpen) {
          withdrawOfferInternal(
            db,
            offer,
            'WITHDRAWN',
            'CONFLICT',
            `Oferta a fost retrasă automat din cauza modificării programului: ${standbyEval.explanationRo} Rezervarea ${flexBooking.passCode} rămâne activă și protejată pe ${targetSession.boothZone} (${minutesToHHMM(targetSession.startTime)}).`,
          );
          changed++;
          continue;
        }
      } else {
        // DIRECT_STANDBY
        const standbyPlan = normalizeGroupPlanInput(
          standbyRowToPlan(standbyRow),
          shows,
          state.festival_clock,
        );
        const standbyEval = evaluateSession(standbyPlan, openSession, {
          festivalClock: state.festival_clock,
          shows,
          bookedPlaces: getBookedPlacesForSession(bookings, openSession.id),
        });

        if (!standbyEval.eligible || !standbyEval.isOpen) {
          withdrawOfferInternal(
            db,
            offer,
            'WITHDRAWN',
            'CONFLICT',
            `Oferta directă a fost retrasă automat: ${standbyEval.explanationRo}`,
          );
          changed++;
          continue;
        }
      }
    }

    return changed;
  });

  return tx();
}

function hasPreviousRejectedOrExpiredOffer(
  db: Database.Database,
  openedSessionId: string,
  flexBookingId: string | null,
  standbyRequestId: string,
): boolean {
  if (flexBookingId === null) {
    const row = db
      .prepare(`
        SELECT 1 FROM swap_offers
        WHERE opened_session_id = ?
          AND flex_booking_id IS NULL
          AND standby_request_id = ?
          AND (status = 'DECLINED' OR resolution_code IN ('DECLINED', 'EXPIRED'))
        LIMIT 1
      `)
      .get(openedSessionId, standbyRequestId);
    return Boolean(row);
  }

  const row = db
    .prepare(`
      SELECT 1 FROM swap_offers
      WHERE opened_session_id = ?
        AND flex_booking_id = ?
        AND standby_request_id = ?
        AND (status = 'DECLINED' OR resolution_code IN ('DECLINED', 'EXPIRED'))
      LIMIT 1
    `)
    .get(openedSessionId, flexBookingId, standbyRequestId);
  return Boolean(row);
}

export function runRedistribution(
  db: Database.Database,
  nowMs: number = Date.now(),
): SwapOfferRecord[] {
  const tx = db.transaction(() => {
    revalidatePendingOffers(db, nowMs);

    const state = getSystemState(db);
    const shows = getShows(db);
    const sessions = getSessions(db);
    const createdOffers: SwapOfferRecord[] = [];

    for (const openSession of sessions) {
      if (state.festival_clock > openSession.cutoffTime) {
        continue;
      }

      // Skip if this open session already has a PENDING offer
      const existingPending = db
        .prepare(
          `SELECT 1 FROM swap_offers WHERE status = 'PENDING' AND opened_session_id = ? LIMIT 1`,
        )
        .get(openSession.id);
      if (existingPending) {
        continue;
      }

      const bookings = getBookings(db);
      const bookedOnOpen = getBookedPlacesForSession(bookings, openSession.id);
      const remainingOnOpen = openSession.capacity - bookedOnOpen;
      if (remainingOnOpen <= 0) {
        continue;
      }

      const waitingRows = db
        .prepare(
          `SELECT rowid, * FROM standby_requests WHERE status = 'WAITING' ORDER BY created_at_ms ASC, rowid ASC`,
        )
        .all() as StandbyRow[];

      if (waitingRows.length === 0) {
        continue;
      }

      // 1. FIFO Direct Standby Match
      let matchedDirect = false;
      for (const waitRow of waitingRows) {
        if (waitRow.group_size > remainingOnOpen) continue;
        if (hasPreviousRejectedOrExpiredOffer(db, openSession.id, null, waitRow.id)) {
          continue;
        }

        const waitPlan = normalizeGroupPlanInput(
          standbyRowToPlan(waitRow),
          shows,
          state.festival_clock,
        );
        const ev = evaluateSession(waitPlan, openSession, {
          festivalClock: state.festival_clock,
          shows,
          bookedPlaces: bookedOnOpen,
        });

        if (ev.eligible && ev.isOpen) {
          const offerId = `offer_${crypto.randomUUID().slice(0, 8)}`;
          const offerBTextRo = `S-au eliberat ${waitRow.group_size} locuri la ${openSession.boothZone} (${minutesToHHMM(openSession.startTime)}–${minutesToHHMM(openSession.endTime)}). Traseu: ${ev.routeTimelineRo}. Confirmați în 120s pentru emiterea pass-ului.`;
          const expiresAtMs = nowMs + OFFER_TTL_MS;

          db.prepare(`
            INSERT INTO swap_offers (
              id, kind, status, resolution_code, opened_session_id, target_session_id,
              flex_booking_id, flex_pass_code, flex_group_name,
              standby_request_id, standby_group_name,
              offer_a_text_ro, offer_b_text_ro,
              flex_accepted, standby_accepted, expires_at_ms,
              explanation_ro, new_flex_pass_code, new_standby_pass_code,
              created_at_clock, created_at_ms
            ) VALUES (?, 'DIRECT_STANDBY', 'PENDING', NULL, ?, ?, NULL, NULL, NULL, ?, ?, NULL, ?, 1, 0, ?, NULL, NULL, NULL, ?, ?)
          `).run(
            offerId,
            openSession.id,
            openSession.id,
            waitRow.id,
            waitRow.group_name,
            offerBTextRo,
            expiresAtMs,
            state.festival_clock,
            nowMs,
          );

          db.prepare(`UPDATE standby_requests SET status = 'OFFERED' WHERE id = ?`).run(
            waitRow.id,
          );

          const inserted = db
            .prepare('SELECT * FROM swap_offers WHERE id = ?')
            .get(offerId) as SwapOfferRow;
          createdOffers.push(mapOfferRow(inserted));
          matchedDirect = true;
          break;
        }
      }

      if (matchedDirect) {
        continue;
      }

      // 2. 1-Hop Voluntary Swap Match with flexible active bookings on LATER sessions
      const laterSessions = sessions.filter((s) => s.startTime > openSession.startTime);
      let matchedSwap = false;

      for (const laterSession of laterSessions) {
        if (matchedSwap) break;

        const flexCandidates = bookings.filter(
          (b) =>
            b.sessionId === laterSession.id &&
            b.status === 'ACTIVE' &&
            b.flexible &&
            b.lockedByOfferId === null &&
            b.groupSize <= remainingOnOpen,
        );

        for (const flexBooking of flexCandidates) {
          if (matchedSwap) break;

          const flexCheck = checkFlexBookingEligibilityForSession(
            flexBooking,
            openSession,
            state.festival_clock,
            shows,
          );
          if (!flexCheck.ok) {
            continue;
          }

          const bookedOnLaterWithoutFlex = Math.max(
            0,
            getBookedPlacesForSession(bookings, laterSession.id) - flexBooking.groupSize,
          );

          for (const waitRow of waitingRows) {
            if (
              hasPreviousRejectedOrExpiredOffer(
                db,
                openSession.id,
                flexBooking.id,
                waitRow.id,
              )
            ) {
              continue;
            }

            const waitPlan = normalizeGroupPlanInput(
              standbyRowToPlan(waitRow),
              shows,
              state.festival_clock,
            );
            const evLater = evaluateSession(waitPlan, laterSession, {
              festivalClock: state.festival_clock,
              shows,
              bookedPlaces: bookedOnLaterWithoutFlex,
            });

            if (evLater.eligible && evLater.isOpen) {
              const offerId = `offer_${crypto.randomUUID().slice(0, 8)}`;
              const expiresAtMs = nowMs + OFFER_TTL_MS;

              const offerATextRo = `S-au eliberat ${flexBooking.groupSize} locuri mai devreme la ${openSession.boothZone} (${minutesToHHMM(openSession.startTime)}–${minutesToHHMM(openSession.endTime)}). De la ${flexBooking.currentZone} faceți ${flexCheck.walkMinutes} min pe jos și ajungeți la ${minutesToHHMM(flexCheck.arrivalMinutes)} (check-in până la ${minutesToHHMM(openSession.cutoffTime)}). Confirmați mutarea mai devreme ca un alt grup de ${waitRow.group_size} să preia sesiunea de la ${minutesToHHMM(laterSession.startTime)}?`;

              const offerBTextRo = `Se eliberează ${waitRow.group_size} locuri la ${laterSession.boothZone} (${minutesToHHMM(laterSession.startTime)}–${minutesToHHMM(laterSession.endTime)}) prin schimb voluntar. Traseu: ${evLater.routeTimelineRo}. Confirmați locul în 120s?`;

              db.prepare(`
                INSERT INTO swap_offers (
                  id, kind, status, resolution_code, opened_session_id, target_session_id,
                  flex_booking_id, flex_pass_code, flex_group_name,
                  standby_request_id, standby_group_name,
                  offer_a_text_ro, offer_b_text_ro,
                  flex_accepted, standby_accepted, expires_at_ms,
                  explanation_ro, new_flex_pass_code, new_standby_pass_code,
                  created_at_clock, created_at_ms
                ) VALUES (?, 'ONE_HOP_SWAP', 'PENDING', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, NULL, NULL, NULL, ?, ?)
              `).run(
                offerId,
                openSession.id,
                laterSession.id,
                flexBooking.id,
                flexBooking.passCode,
                flexBooking.groupName,
                waitRow.id,
                waitRow.group_name,
                offerATextRo,
                offerBTextRo,
                expiresAtMs,
                state.festival_clock,
                nowMs,
              );

              db.prepare(`UPDATE bookings SET locked_by_offer_id = ? WHERE id = ?`).run(
                offerId,
                flexBooking.id,
              );
              db.prepare(`UPDATE standby_requests SET status = 'OFFERED' WHERE id = ?`).run(
                waitRow.id,
              );

              const inserted = db
                .prepare('SELECT * FROM swap_offers WHERE id = ?')
                .get(offerId) as SwapOfferRow;
              createdOffers.push(mapOfferRow(inserted));
              matchedSwap = true;
              break;
            }
          }
        }
      }
    }

    return createdOffers;
  });

  return tx();
}

export function computeKpis(
  sessions: ActivitySession[],
  bookings: BookingRecord[],
  duplicateScansBlocked: number,
): SponsorKpis {
  const totalCapacity = sessions.reduce((acc, s) => acc + s.capacity, 0);
  let bookedPlaces = 0;
  let verifiedAttendance = 0;
  let walkInAttendance = 0;
  let standbyRecoveredPlaces = 0;

  for (const b of bookings) {
    if (b.status === 'ACTIVE' || b.status === 'CHECKED_IN') {
      bookedPlaces += b.groupSize;
      if (b.source === 'STANDBY_DIRECT' || b.source === 'STANDBY_SWAP') {
        standbyRecoveredPlaces += b.groupSize;
      }
    }
    if (b.status === 'CHECKED_IN') {
      const present = b.verifiedCount ?? 0;
      verifiedAttendance += present;
      if (b.source === 'WALK_IN') {
        walkInAttendance += present;
      }
    }
  }

  return {
    totalCapacity,
    bookedPlaces,
    verifiedAttendance,
    walkInAttendance,
    standbyRecoveredPlaces,
    duplicateScansBlocked,
  };
}

export function getSnapshot(
  db: Database.Database,
  lanOrigin: string = 'http://localhost:3000',
  nowMs: number = Date.now(),
): FestivalSnapshot {
  const state = getSystemState(db);
  const shows = getShows(db);
  const sessions = getSessions(db);
  const bookings = getBookings(db);

  const standbyRows = db
    .prepare('SELECT rowid, * FROM standby_requests ORDER BY created_at_ms ASC, rowid ASC')
    .all() as StandbyRow[];

  const standbyRequests: StandbyRequestRecord[] = standbyRows.map((row) => {
    const plan = normalizeGroupPlanInput(standbyRowToPlan(row), shows, state.festival_clock);
    const evaluations = sessions.map((session) =>
      evaluateSession(plan, session, {
        festivalClock: state.festival_clock,
        shows,
        bookedPlaces: getBookedPlacesForSession(bookings, session.id),
      }),
    );

    return {
      id: row.id,
      groupName: row.group_name,
      groupSize: row.group_size,
      originZone: row.origin_zone,
      stayUntilEnd: Boolean(row.stay_until_end),
      stayUntilShowId: row.stay_until_show_id,
      availableFrom: plan.availableFrom,
      nextStage: plan.nextStage,
      nextShowId: plan.nextShowId,
      nextShowTime: plan.nextShowTime,
      bufferMinutes: plan.bufferMinutes,
      targetArrival: plan.targetArrival,
      status: row.status,
      assignedPassCode: row.assigned_pass_code,
      createdAtClock: row.created_at_clock,
      createdAtMs: row.created_at_ms,
      evaluations,
    };
  });

  const offerRows = db
    .prepare('SELECT * FROM swap_offers ORDER BY created_at_ms DESC, rowid DESC')
    .all() as SwapOfferRow[];
  const swapOffers = offerRows.map(mapOfferRow);

  const kpis = computeKpis(sessions, bookings, state.duplicate_scans_blocked);

  return {
    festivalClock: state.festival_clock,
    resetEpoch: state.reset_epoch,
    serverNowMs: nowMs,
    lanOrigin,
    shows,
    sessions,
    bookings,
    standbyRequests,
    swapOffers,
    kpis,
  };
}

export function createDirectBooking(
  db: Database.Database,
  sessionId: string,
  planInput: Partial<GroupPlanInput>,
  nowMs: number = Date.now(),
): BookingRecord {
  const tx = db.transaction(() => {
    revalidatePendingOffers(db, nowMs);
    const state = getSystemState(db);
    const shows = getShows(db);
    const sessions = getSessions(db);
    const bookings = getBookings(db);

    const session = sessions.find((s) => s.id === sessionId);
    if (!session) {
      throw new DomainError('Sesiunea selectată nu există.', 404);
    }

    const plan = normalizeGroupPlanInput(planInput, shows, state.festival_clock);
    const bookedPlaces = getBookedPlacesForSession(bookings, session.id);
    const evaluation = evaluateSession(plan, session, {
      festivalClock: state.festival_clock,
      shows,
      bookedPlaces,
    });

    if (!evaluation.eligible) {
      throw new DomainError(evaluation.explanationRo, 400);
    }
    if (!evaluation.isOpen) {
      throw new DomainError(
        `Sesiunea ${session.boothZone} nu mai are suficiente locuri libere pentru ${plan.groupSize} persoane.`,
        409,
      );
    }

    // If a PENDING offer relied on these open seats and remaining won't suffice, withdraw it
    const remainingAfter = evaluation.remainingPlaces - plan.groupSize;
    const pendingOffersOnSession = db
      .prepare(`SELECT * FROM swap_offers WHERE status = 'PENDING' AND opened_session_id = ?`)
      .all(session.id) as SwapOfferRow[];

    for (const offer of pendingOffersOnSession) {
      const needed = offer.flex_booking_id
        ? (bookings.find((b) => b.id === offer.flex_booking_id)?.groupSize ?? 4)
        : 1;
      if (remainingAfter < needed) {
        withdrawOfferInternal(
          db,
          offer,
          'WITHDRAWN',
          'CONFLICT',
          `Locurile deschise de la ${session.boothZone} au fost rezervate direct.`,
        );
      }
    }

    const id = `booking_${crypto.randomUUID().slice(0, 8)}`;
    const passCode = generateUniquePassCode(db, session.boothZone);

    db.prepare(`
      INSERT INTO bookings (
        id, session_id, group_name, group_size, pass_code, current_zone,
        flexible, status, source, verified_count, checked_in_at, replaced_by_pass_code,
        onward_stage, onward_show_id, buffer_minutes, created_at_clock, locked_by_offer_id
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 'ACTIVE', 'DIRECT', NULL, NULL, NULL, ?, ?, ?, ?, NULL)
    `).run(
      id,
      session.id,
      plan.groupName,
      plan.groupSize,
      passCode,
      plan.originZone,
      plan.nextStage,
      plan.nextShowId,
      plan.nextStage ? plan.bufferMinutes : null,
      state.festival_clock,
    );

    const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow;
    return mapBookingRow(row);
  });

  return tx();
}

export function joinStandby(
  db: Database.Database,
  planInput: Partial<GroupPlanInput>,
  nowMs: number = Date.now(),
): StandbyRequestRecord {
  const tx = db.transaction(() => {
    const state = getSystemState(db);
    const shows = getShows(db);
    const plan = normalizeGroupPlanInput(planInput, shows, state.festival_clock);

    if (plan.groupSize > 4) {
      throw new DomainError(
        'Capacitate depășită: standul primește maximum 4 persoane simultan și nu despărțim grupul.',
        400,
      );
    }

    const id = `standby_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO standby_requests (
        id, group_name, group_size, origin_zone, stay_until_end, stay_until_show_id,
        available_from, next_stage, next_show_id, next_show_time, buffer_minutes,
        target_arrival, status, assigned_pass_code, created_at_clock, created_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'WAITING', NULL, ?, ?)
    `).run(
      id,
      plan.groupName,
      plan.groupSize,
      plan.originZone,
      plan.stayUntilEnd ? 1 : 0,
      plan.stayUntilShowId,
      plan.availableFrom,
      plan.nextStage,
      plan.nextShowId,
      plan.nextShowTime,
      plan.bufferMinutes,
      plan.targetArrival,
      state.festival_clock,
      nowMs,
    );

    runRedistribution(db, nowMs);

    const snap = getSnapshot(db, 'http://localhost:3000', nowMs);
    const created = snap.standbyRequests.find((r) => r.id === id);
    if (!created) {
      throw new Error('Failed to retrieve created standby request');
    }
    return created;
  });

  return tx();
}

export function cancelStandby(
  db: Database.Database,
  standbyId: string,
  nowMs: number = Date.now(),
): void {
  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT * FROM standby_requests WHERE id = ?')
      .get(standbyId) as StandbyRow | undefined;
    if (!row) {
      throw new DomainError('Cererea de standby nu a fost găsită.', 404);
    }

    const pendingOffers = db
      .prepare(`SELECT * FROM swap_offers WHERE status = 'PENDING' AND standby_request_id = ?`)
      .all(standbyId) as SwapOfferRow[];

    for (const offer of pendingOffers) {
      const explanation = offer.flex_pass_code
        ? `Cererea de standby a fost retrasă. Rezervarea ${offer.flex_pass_code} rămâne activă și protejată.`
        : 'Cererea de standby a fost anulată.';
      withdrawOfferInternal(db, offer, 'WITHDRAWN', 'DECLINED', explanation);
    }

    db.prepare(`UPDATE standby_requests SET status = 'CANCELLED' WHERE id = ?`).run(standbyId);
    runRedistribution(db, nowMs);
  });

  tx();
}

export function cancelBooking(
  db: Database.Database,
  bookingIdOrCode: string,
  nowMs: number = Date.now(),
): void {
  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT * FROM bookings WHERE id = ? OR UPPER(pass_code) = UPPER(?)')
      .get(bookingIdOrCode, bookingIdOrCode) as BookingRow | undefined;

    if (!row) {
      throw new DomainError('Rezervarea nu a fost găsită.', 404);
    }
    if (row.status !== 'ACTIVE') {
      throw new DomainError(
        `Rezervarea ${row.pass_code} nu poate fi anulată deoarece are statusul ${row.status}.`,
        400,
      );
    }

    if (row.locked_by_offer_id) {
      const lockedOffer = db
        .prepare(`SELECT * FROM swap_offers WHERE id = ? AND status = 'PENDING'`)
        .get(row.locked_by_offer_id) as SwapOfferRow | undefined;
      if (lockedOffer) {
        withdrawOfferInternal(
          db,
          lockedOffer,
          'WITHDRAWN',
          'CONFLICT',
          `Rezervarea flexibilă ${row.pass_code} a fost anulată.`,
        );
      }
    }

    db.prepare(`
      UPDATE bookings
      SET status = 'CANCELLED',
          locked_by_offer_id = NULL
      WHERE id = ?
    `).run(row.id);

    runRedistribution(db, nowMs);
  });

  tx();
}

export function recordWalkIn(
  db: Database.Database,
  sessionId: string,
  partySize: number,
  nowMs: number = Date.now(),
): BookingRecord {
  const tx = db.transaction(() => {
    const state = getSystemState(db);
    const sessions = getSessions(db);
    const bookings = getBookings(db);

    const session = sessions.find((s) => s.id === sessionId);
    if (!session) {
      throw new DomainError('Sesiunea nu există.', 404);
    }

    if (!Number.isInteger(partySize) || partySize < 1) {
      throw new DomainError('Mărimea grupului walk-in trebuie să fie cel puțin 1.', 400);
    }

    if (state.festival_clock > session.cutoffTime) {
      throw new DomainError(
        `Check-in închis pentru ${session.boothZone}: ora actuală ${minutesToHHMM(state.festival_clock)} depășește limita ${minutesToHHMM(session.cutoffTime)}.`,
        400,
      );
    }

    const bookedPlaces = getBookedPlacesForSession(bookings, session.id);
    const remainingPlaces = session.capacity - bookedPlaces;

    if (partySize > remainingPlaces) {
      throw new DomainError(
        `Locuri insuficiente la ${session.boothZone}: mai sunt doar ${Math.max(0, remainingPlaces)} locuri libere.`,
        400,
      );
    }

    const id = `booking_${crypto.randomUUID().slice(0, 8)}`;
    const passCode = generateUniquePassCode(db, session.boothZone);

    db.prepare(`
      INSERT INTO bookings (
        id, session_id, group_name, group_size, pass_code, current_zone,
        flexible, status, source, verified_count, checked_in_at, replaced_by_pass_code,
        onward_stage, onward_show_id, buffer_minutes, created_at_clock, locked_by_offer_id
      ) VALUES (?, ?, 'Walk-in Direct', ?, ?, ?, 0, 'CHECKED_IN', 'WALK_IN', ?, ?, NULL, NULL, NULL, NULL, ?, NULL)
    `).run(
      id,
      session.id,
      partySize,
      passCode,
      session.boothZone,
      partySize,
      state.festival_clock,
      state.festival_clock,
    );

    // Withdraw any PENDING SwapOffer using this sessionId
    const pendingOffers = db
      .prepare(`
        SELECT * FROM swap_offers
        WHERE status = 'PENDING'
          AND (opened_session_id = ? OR (kind = 'DIRECT_STANDBY' AND target_session_id = ?))
      `)
      .all(session.id, session.id) as SwapOfferRow[];

    for (const offer of pendingOffers) {
      const explanationRo = offer.flex_pass_code
        ? `Oferta a fost retrasă deoarece locurile deschise la ${session.boothZone} (${minutesToHHMM(session.startTime)}) au fost ocupate la stand de un grup walk-in (${partySize} pers.). Rezervarea ${offer.flex_pass_code} rămâne activă și protejată.`
        : `Oferta a fost retrasă deoarece locurile de la ${session.boothZone} (${minutesToHHMM(session.startTime)}) au fost ocupate de un grup walk-in (${partySize} pers.).`;
      withdrawOfferInternal(db, offer, 'WITHDRAWN', 'WALK_IN', explanationRo);
    }

    // If seats still remain on the session, attempt redistribution for smaller waiting groups
    if (remainingPlaces - partySize > 0) {
      runRedistribution(db, nowMs);
    }

    const inserted = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow;
    return mapBookingRow(inserted);
  });

  return tx();
}

export function respondToOffer(
  db: Database.Database,
  offerId: string,
  params: { actor: 'FLEX' | 'STANDBY'; accept: boolean },
  nowMs: number = Date.now(),
): SwapOfferRecord {
  const tx = db.transaction(() => {
    expireDueOffers(db, nowMs);

    const offer = db
      .prepare('SELECT * FROM swap_offers WHERE id = ?')
      .get(offerId) as SwapOfferRow | undefined;
    if (!offer) {
      throw new DomainError('Oferta nu a fost găsită.', 404);
    }

    if (offer.status !== 'PENDING') {
      return mapOfferRow(offer);
    }

    if (!params.accept) {
      const explanationRo =
        params.actor === 'FLEX'
          ? `Schimbul a fost refuzat de ${offer.flex_group_name ?? 'grupul flexibil'}. Rezervarea ${offer.flex_pass_code} rămâne activă și protejată, iar cererea de standby revine în așteptare.`
          : `Oferta a fost refuzată de ${offer.standby_group_name}.${offer.flex_pass_code ? ` Rezervarea ${offer.flex_pass_code} rămâne activă și protejată.` : ''}`;

      withdrawOfferInternal(db, offer, 'DECLINED', 'DECLINED', explanationRo);
      runRedistribution(db, nowMs);

      const updated = db
        .prepare('SELECT * FROM swap_offers WHERE id = ?')
        .get(offerId) as SwapOfferRow;
      return mapOfferRow(updated);
    }

    // Actor accepted: first revalidate live constraints
    revalidatePendingOffers(db, nowMs);
    const refreshedOffer = db
      .prepare('SELECT * FROM swap_offers WHERE id = ?')
      .get(offerId) as SwapOfferRow;
    if (refreshedOffer.status !== 'PENDING') {
      return mapOfferRow(refreshedOffer);
    }

    const nextFlexAccepted =
      params.actor === 'FLEX' ? 1 : refreshedOffer.flex_accepted;
    const nextStandbyAccepted =
      params.actor === 'STANDBY' ? 1 : refreshedOffer.standby_accepted;

    db.prepare(`
      UPDATE swap_offers
      SET flex_accepted = ?,
          standby_accepted = ?
      WHERE id = ?
    `).run(nextFlexAccepted, nextStandbyAccepted, offerId);

    if (!(nextFlexAccepted && nextStandbyAccepted)) {
      const partial = db
        .prepare('SELECT * FROM swap_offers WHERE id = ?')
        .get(offerId) as SwapOfferRow;
      return mapOfferRow(partial);
    }

    // BOTH accepted -> Atomic Swap / Standby Fulfillment Commit
    const state = getSystemState(db);
    const shows = getShows(db);
    const sessions = getSessions(db);
    const bookings = getBookings(db);
    const openSession = sessions.find((s) => s.id === refreshedOffer.opened_session_id);
    const targetSession = sessions.find((s) => s.id === refreshedOffer.target_session_id);
    const standbyRow = db
      .prepare('SELECT * FROM standby_requests WHERE id = ?')
      .get(refreshedOffer.standby_request_id) as StandbyRow | undefined;

    if (!openSession || !targetSession || !standbyRow) {
      throw new DomainError('Datele sesiunii sau cererii de standby lipsesc.', 400);
    }

    if (refreshedOffer.kind === 'ONE_HOP_SWAP') {
      const flexBooking = bookings.find((b) => b.id === refreshedOffer.flex_booking_id);
      if (!flexBooking || flexBooking.status !== 'ACTIVE') {
        withdrawOfferInternal(
          db,
          refreshedOffer,
          'WITHDRAWN',
          'CONFLICT',
          'Rezervarea flexibilă nu mai este activă.',
        );
        return mapOfferRow(
          db.prepare('SELECT * FROM swap_offers WHERE id = ?').get(offerId) as SwapOfferRow,
        );
      }

      const flexCheck = checkFlexBookingEligibilityForSession(
        flexBooking,
        openSession,
        state.festival_clock,
        shows,
      );
      if (!flexCheck.ok) {
        withdrawOfferInternal(
          db,
          refreshedOffer,
          'WITHDRAWN',
          'CONFLICT',
          `Oferta a fost retrasă automat: ${flexCheck.reasonRo} Rezervarea ${flexBooking.passCode} rămâne activă și protejată.`,
        );
        return mapOfferRow(
          db.prepare('SELECT * FROM swap_offers WHERE id = ?').get(offerId) as SwapOfferRow,
        );
      }

      const bookedOnLaterWithoutFlex = Math.max(
        0,
        getBookedPlacesForSession(bookings, targetSession.id) - flexBooking.groupSize,
      );
      const standbyPlan = normalizeGroupPlanInput(
        standbyRowToPlan(standbyRow),
        shows,
        state.festival_clock,
      );
      const standbyEval = evaluateSession(standbyPlan, targetSession, {
        festivalClock: state.festival_clock,
        shows,
        bookedPlaces: bookedOnLaterWithoutFlex,
      });

      if (!standbyEval.eligible || !standbyEval.isOpen) {
        withdrawOfferInternal(
          db,
          refreshedOffer,
          'WITHDRAWN',
          'CONFLICT',
          `Oferta a fost retrasă automat: ${standbyEval.explanationRo} Rezervarea ${flexBooking.passCode} rămâne activă și protejată.`,
        );
        return mapOfferRow(
          db.prepare('SELECT * FROM swap_offers WHERE id = ?').get(offerId) as SwapOfferRow,
        );
      }

      const newWestCode = generateUniquePassCode(db, openSession.boothZone);
      // Mark E892 SWAPPED_OUT and unlock
      db.prepare(`
        UPDATE bookings
        SET status = 'SWAPPED_OUT',
            replaced_by_pass_code = ?,
            locked_by_offer_id = NULL
        WHERE id = ?
      `).run(newWestCode, flexBooking.id);

      // Insert Andrew's new ACTIVE booking on West Booth (source = 'INITIAL' so standbyRecoveredPlaces counts only the 4 standby seats)
      const newFlexBookingId = `booking_${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`
        INSERT INTO bookings (
          id, session_id, group_name, group_size, pass_code, current_zone,
          flexible, status, source, verified_count, checked_in_at, replaced_by_pass_code,
          onward_stage, onward_show_id, buffer_minutes, created_at_clock, locked_by_offer_id
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 'ACTIVE', 'INITIAL', NULL, NULL, NULL, ?, ?, ?, ?, NULL)
      `).run(
        newFlexBookingId,
        openSession.id,
        flexBooking.groupName,
        flexBooking.groupSize,
        newWestCode,
        flexBooking.currentZone,
        flexBooking.onwardStage,
        flexBooking.onwardShowId,
        flexBooking.bufferMinutes,
        state.festival_clock,
      );

      const newEastCode = generateUniquePassCode(db, targetSession.boothZone);
      const newStandbyBookingId = `booking_${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`
        INSERT INTO bookings (
          id, session_id, group_name, group_size, pass_code, current_zone,
          flexible, status, source, verified_count, checked_in_at, replaced_by_pass_code,
          onward_stage, onward_show_id, buffer_minutes, created_at_clock, locked_by_offer_id
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 'ACTIVE', 'STANDBY_SWAP', NULL, NULL, NULL, ?, ?, ?, ?, NULL)
      `).run(
        newStandbyBookingId,
        targetSession.id,
        standbyPlan.groupName,
        standbyPlan.groupSize,
        newEastCode,
        standbyPlan.originZone,
        standbyPlan.nextStage,
        standbyPlan.nextShowId,
        standbyPlan.nextStage ? standbyPlan.bufferMinutes : null,
        state.festival_clock,
      );

      db.prepare(`
        UPDATE standby_requests
        SET status = 'FULFILLED',
            assigned_pass_code = ?
        WHERE id = ?
      `).run(newEastCode, standbyRow.id);

      const explanationRo = `Schimb voluntar finalizat atomic! ${flexBooking.groupName} s-a mutat la ${openSession.boothZone} (${minutesToHHMM(openSession.startTime)}) cu pass-ul ${newWestCode}, iar ${standbyPlan.groupName} a preluat ${targetSession.boothZone} (${minutesToHHMM(targetSession.startTime)}) cu pass-ul ${newEastCode}.`;

      db.prepare(`
        UPDATE swap_offers
        SET status = 'COMPLETED',
            resolution_code = 'COMPLETED',
            flex_accepted = 1,
            standby_accepted = 1,
            new_flex_pass_code = ?,
            new_standby_pass_code = ?,
            explanation_ro = ?
        WHERE id = ?
      `).run(newWestCode, newEastCode, explanationRo, offerId);
    } else {
      // DIRECT_STANDBY commit
      const standbyPlan = normalizeGroupPlanInput(
        standbyRowToPlan(standbyRow),
        shows,
        state.festival_clock,
      );
      const standbyEval = evaluateSession(standbyPlan, openSession, {
        festivalClock: state.festival_clock,
        shows,
        bookedPlaces: getBookedPlacesForSession(bookings, openSession.id),
      });

      if (!standbyEval.eligible || !standbyEval.isOpen) {
        withdrawOfferInternal(
          db,
          refreshedOffer,
          'WITHDRAWN',
          'CONFLICT',
          `Oferta directă a fost retrasă automat: ${standbyEval.explanationRo}`,
        );
        return mapOfferRow(
          db.prepare('SELECT * FROM swap_offers WHERE id = ?').get(offerId) as SwapOfferRow,
        );
      }

      const newPassCode = generateUniquePassCode(db, openSession.boothZone);
      const newBookingId = `booking_${crypto.randomUUID().slice(0, 8)}`;

      db.prepare(`
        INSERT INTO bookings (
          id, session_id, group_name, group_size, pass_code, current_zone,
          flexible, status, source, verified_count, checked_in_at, replaced_by_pass_code,
          onward_stage, onward_show_id, buffer_minutes, created_at_clock, locked_by_offer_id
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 'ACTIVE', 'STANDBY_DIRECT', NULL, NULL, NULL, ?, ?, ?, ?, NULL)
      `).run(
        newBookingId,
        openSession.id,
        standbyPlan.groupName,
        standbyPlan.groupSize,
        newPassCode,
        standbyPlan.originZone,
        standbyPlan.nextStage,
        standbyPlan.nextShowId,
        standbyPlan.nextStage ? standbyPlan.bufferMinutes : null,
        state.festival_clock,
      );

      db.prepare(`
        UPDATE standby_requests
        SET status = 'FULFILLED',
            assigned_pass_code = ?
        WHERE id = ?
      `).run(newPassCode, standbyRow.id);

      const explanationRo = `Loc confirmat din standby! ${standbyPlan.groupName} a primit pass-ul ${newPassCode} pentru ${openSession.boothZone} (${minutesToHHMM(openSession.startTime)}).`;

      db.prepare(`
        UPDATE swap_offers
        SET status = 'COMPLETED',
            resolution_code = 'COMPLETED',
            standby_accepted = 1,
            new_standby_pass_code = ?,
            explanation_ro = ?
        WHERE id = ?
      `).run(newPassCode, explanationRo, offerId);
    }

    // Check if any remaining capacity can still serve another waiting group
    runRedistribution(db, nowMs);

    const completedRow = db
      .prepare('SELECT * FROM swap_offers WHERE id = ?')
      .get(offerId) as SwapOfferRow;
    return mapOfferRow(completedRow);
  });

  return tx();
}

export function getPassDetail(
  db: Database.Database,
  code: string,
  lanOrigin: string = 'http://localhost:3000',
  nowMs: number = Date.now(),
): PassDetailResponse {
  expireDueOffers(db, nowMs);
  const snapshot = getSnapshot(db, lanOrigin, nowMs);
  const normalizedCode = code.trim().toUpperCase();
  const booking = snapshot.bookings.find((b) => b.passCode.toUpperCase() === normalizedCode);

  if (!booking) {
    throw new DomainError(`Pass-ul "${code}" nu a fost găsit.`, 404);
  }

  const session = snapshot.sessions.find((s) => s.id === booking.sessionId);
  if (!session) {
    throw new DomainError('Sesiunea asociată pass-ului nu a fost găsită.', 404);
  }

  let onwardWalkMinutes: number | null = null;
  let onwardArrivalMinutes: number | null = null;
  let onwardTargetMinutes: number | null = null;
  let onwardReserveMinutes: number | null = null;

  if (booking.onwardStage !== null) {
    onwardWalkMinutes = getWalkMinutes(session.boothZone, booking.onwardStage);
    onwardArrivalMinutes = session.endTime + onwardWalkMinutes;
    if (booking.onwardShowId) {
      const show = snapshot.shows.find((s) => s.id === booking.onwardShowId);
      if (show) {
        onwardTargetMinutes = show.timeMinutes - (booking.bufferMinutes ?? 0);
        onwardReserveMinutes = onwardTargetMinutes - onwardArrivalMinutes;
      }
    }
  }

  const pendingOffer =
    snapshot.swapOffers.find(
      (o) =>
        o.status === 'PENDING' &&
        (o.flexBookingId === booking.id ||
          o.flexPassCode?.toUpperCase() === normalizedCode),
    ) ?? null;

  const latestResolvedOffer =
    snapshot.swapOffers.find(
      (o) =>
        o.status !== 'PENDING' &&
        (o.flexBookingId === booking.id ||
          o.flexPassCode?.toUpperCase() === normalizedCode ||
          o.newFlexPassCode?.toUpperCase() === normalizedCode ||
          o.newStandbyPassCode?.toUpperCase() === normalizedCode),
    ) ?? null;

  return {
    booking,
    session,
    onwardWalkMinutes,
    onwardArrivalMinutes,
    onwardTargetMinutes,
    onwardReserveMinutes,
    pendingOffer,
    latestResolvedOffer,
    snapshot,
  };
}

export function updatePass(
  db: Database.Database,
  code: string,
  patch: { currentZone?: FestivalZone; flexible?: boolean },
  lanOrigin: string = 'http://localhost:3000',
  nowMs: number = Date.now(),
): PassDetailResponse {
  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT * FROM bookings WHERE UPPER(pass_code) = UPPER(?)')
      .get(code.trim()) as BookingRow | undefined;

    if (!row) {
      throw new DomainError(`Pass-ul "${code}" nu a fost găsit.`, 404);
    }

    const nextZone =
      patch.currentZone !== undefined ? patch.currentZone : row.current_zone;
    if (!isValidFestivalZone(nextZone)) {
      throw new DomainError(`Zonă invalidă: "${String(patch.currentZone)}".`, 400);
    }

    const nextFlexible =
      patch.flexible !== undefined ? (patch.flexible ? 1 : 0) : row.flexible;

    db.prepare(`
      UPDATE bookings
      SET current_zone = ?,
          flexible = ?
      WHERE id = ?
    `).run(nextZone, nextFlexible, row.id);

    revalidatePendingOffers(db, nowMs);
    runRedistribution(db, nowMs);
  });

  tx();
  return getPassDetail(db, code, lanOrigin, nowMs);
}

export function checkInPass(
  db: Database.Database,
  passCode: string,
  presentCountInput: number | undefined,
  lanOrigin: string = 'http://localhost:3000',
  nowMs: number = Date.now(),
): { httpStatus: number; payload: CheckInResponse } {
  const tx = db.transaction((): { httpStatus: number; payload: CheckInResponse } => {
    const trimmedCode = passCode.trim();
    const row = db
      .prepare('SELECT * FROM bookings WHERE UPPER(pass_code) = UPPER(?)')
      .get(trimmedCode) as BookingRow | undefined;

    if (!row) {
      return {
        httpStatus: 404,
        payload: {
          ok: false,
          duplicate: false,
          messageRo: `Codul de pass "${trimmedCode}" nu a fost găsit.`,
          booking: null,
          snapshot: getSnapshot(db, lanOrigin, nowMs),
        },
      };
    }

    // 1. Anti-duplicate idempotency check FIRST
    if (row.status === 'CHECKED_IN') {
      db.prepare(`
        UPDATE system_state
        SET duplicate_scans_blocked = duplicate_scans_blocked + 1,
            updated_at_ms = ?
        WHERE id = 1
      `).run(nowMs);

      const booking = mapBookingRow(row);
      const usedTime = minutesToHHMM(row.checked_in_at ?? getSystemState(db).festival_clock);
      return {
        httpStatus: 409,
        payload: {
          ok: false,
          duplicate: true,
          messageRo: `Pass deja utilizat la ${usedTime}! Prezența nu a fost dublată.`,
          booking,
          snapshot: getSnapshot(db, lanOrigin, nowMs),
        },
      };
    }

    if (row.status === 'SWAPPED_OUT') {
      return {
        httpStatus: 400,
        payload: {
          ok: false,
          duplicate: false,
          messageRo: `Pass-ul ${row.pass_code} a fost înlocuit prin swap cu ${row.replaced_by_pass_code ?? 'un pass nou'}.`,
          booking: mapBookingRow(row),
          snapshot: getSnapshot(db, lanOrigin, nowMs),
        },
      };
    }

    if (row.status !== 'ACTIVE') {
      return {
        httpStatus: 400,
        payload: {
          ok: false,
          duplicate: false,
          messageRo: `Pass-ul ${row.pass_code} a fost anulat și nu mai este valid.`,
          booking: mapBookingRow(row),
          snapshot: getSnapshot(db, lanOrigin, nowMs),
        },
      };
    }

    const state = getSystemState(db);
    const sessionRow = db
      .prepare('SELECT * FROM sessions WHERE id = ?')
      .get(row.session_id) as SessionRow;

    if (state.festival_clock > sessionRow.cutoff_time) {
      return {
        httpStatus: 400,
        payload: {
          ok: false,
          duplicate: false,
          messageRo: `Check-in închis! Ora actuală (${minutesToHHMM(state.festival_clock)}) depășește limita de check-in (${minutesToHHMM(sessionRow.cutoff_time)}) pentru ${sessionRow.booth_zone}.`,
          booking: mapBookingRow(row),
          snapshot: getSnapshot(db, lanOrigin, nowMs),
        },
      };
    }

    const presentCount =
      presentCountInput === undefined || presentCountInput === null
        ? row.group_size
        : Number(presentCountInput);

    if (!Number.isInteger(presentCount) || presentCount < 1 || presentCount > row.group_size) {
      return {
        httpStatus: 400,
        payload: {
          ok: false,
          duplicate: false,
          messageRo: `Numărul de persoane prezente trebuie să fie între 1 și ${row.group_size}.`,
          booking: mapBookingRow(row),
          snapshot: getSnapshot(db, lanOrigin, nowMs),
        },
      };
    }

    if (row.locked_by_offer_id) {
      const pendingOffer = db
        .prepare(`SELECT * FROM swap_offers WHERE id = ? AND status = 'PENDING'`)
        .get(row.locked_by_offer_id) as SwapOfferRow | undefined;
      if (pendingOffer) {
        withdrawOfferInternal(
          db,
          pendingOffer,
          'WITHDRAWN',
          'CONFLICT',
          `Rezervarea ${row.pass_code} a efectuat deja check-in-ul la stand.`,
        );
      }
    }

    db.prepare(`
      UPDATE bookings
      SET status = 'CHECKED_IN',
          verified_count = ?,
          checked_in_at = ?,
          locked_by_offer_id = NULL
      WHERE id = ?
    `).run(presentCount, state.festival_clock, row.id);

    const updatedRow = db
      .prepare('SELECT * FROM bookings WHERE id = ?')
      .get(row.id) as BookingRow;
    const updatedBooking = mapBookingRow(updatedRow);

    return {
      httpStatus: 200,
      payload: {
        ok: true,
        duplicate: false,
        messageRo: `Check-in confirmat: ${presentCount}/${row.group_size} persoane verificate la ${minutesToHHMM(state.festival_clock)}.`,
        booking: updatedBooking,
        snapshot: getSnapshot(db, lanOrigin, nowMs),
      },
    };
  });

  return tx();
}

export function opsSetClock(
  db: Database.Database,
  clockInput: string | number,
  nowMs: number = Date.now(),
): void {
  const clockMinutes =
    typeof clockInput === 'number' ? Math.round(clockInput) : hhmmToMinutes(clockInput);

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE system_state
      SET festival_clock = ?,
          updated_at_ms = ?
      WHERE id = 1
    `).run(clockMinutes, nowMs);

    revalidatePendingOffers(db, nowMs);
    runRedistribution(db, nowMs);
  });

  tx();
}

export function opsUpdateShow(
  db: Database.Database,
  showId: string,
  timeInput: string | number,
  nowMs: number = Date.now(),
): void {
  const timeMinutes =
    typeof timeInput === 'number' ? Math.round(timeInput) : hhmmToMinutes(timeInput);

  const tx = db.transaction(() => {
    const existing = db
      .prepare('SELECT id FROM shows WHERE id = ?')
      .get(showId) as { id: string } | undefined;
    if (!existing) {
      throw new DomainError(`Show-ul "${showId}" nu există.`, 404);
    }

    db.prepare('UPDATE shows SET time_minutes = ? WHERE id = ?').run(timeMinutes, showId);

    revalidatePendingOffers(db, nowMs);
    runRedistribution(db, nowMs);
  });

  tx();
}

export function opsReset(db: Database.Database, nowMs: number = Date.now()): number {
  return resetToInitialSeed(db, nowMs);
}
