import { formatFestivalMinutes } from '../../data/mockVenues.js';
import {
  computeEffectiveFestivalMinutes,
  computeEffectiveLineup,
  computeFestivalKpiSummary,
  generateCoreId,
  mintUniqueBookingPassCode,
} from '../domain/clockAndLineup.js';
import type {
  BookingPass,
  CrewProfile,
  FestivalStateSnapshot,
  SessionSlot,
  SolverDecisionTrace,
  SolverPrunedCandidate,
  StandbyRequest,
  SwapEscrow,
  SwapHop,
} from '../domain/types.js';
import {
  getRemainingSessionSeats,
  verifySlotFeasibility,
  type SlotFeasibilityEvaluation,
} from './feasibility.js';

export const ESCROW_TTL_MS = 90_000;
export const AMBIENT_AUTO_RESPONSE_DELAY_MS = 4_500;
export const MAX_SOLVER_TRACES = 40;
export const MAX_AUGMENTING_HOPS = 3;

export interface KnapsackItem {
  request: StandbyRequest;
  crew: CrewProfile;
  evaluation: SlotFeasibilityEvaluation;
  ageRank: number;
}

/**
 * Exact 0/1 knapsack group-preserving bin-packing:
 * Maximizes (1) total seats filled, then (2) FIFO age priority (-sum(ageRank)).
 * Never splits any friend group.
 */
export function solveStandbyKnapsack(
  capacity: number,
  candidates: readonly KnapsackItem[],
): KnapsackItem[] {
  const cap = Math.max(0, Math.floor(capacity));
  if (cap === 0 || candidates.length === 0) return [];

  const fitting = candidates.filter((c) => c.request.partySize <= cap);
  if (fitting.length === 0) return [];

  interface DpCell {
    seats: number;
    negAgeRankSum: number;
    pickedIndices: number[];
  }

  const dp: Array<DpCell | null> = Array.from({ length: cap + 1 }, () => null);
  dp[0] = { seats: 0, negAgeRankSum: 0, pickedIndices: [] };

  for (let idx = 0; idx < fitting.length; idx++) {
    const item = fitting[idx];
    const w = item.request.partySize;
    for (let s = cap; s >= w; s--) {
      const prev = dp[s - w];
      if (!prev) continue;
      const candSeats = prev.seats + w;
      const candNegAge = prev.negAgeRankSum - item.ageRank;
      const existing = dp[s];
      if (
        !existing ||
        candSeats > existing.seats ||
        (candSeats === existing.seats && candNegAge > existing.negAgeRankSum)
      ) {
        dp[s] = {
          seats: candSeats,
          negAgeRankSum: candNegAge,
          pickedIndices: [...prev.pickedIndices, idx],
        };
      }
    }
  }

  let best: DpCell | null = null;
  for (let s = 1; s <= cap; s++) {
    const cell = dp[s];
    if (!cell) continue;
    if (
      !best ||
      cell.seats > best.seats ||
      (cell.seats === best.seats && cell.negAgeRankSum > best.negAgeRankSum)
    ) {
      best = cell;
    }
  }

  if (!best) return [];
  return best.pickedIndices.map((i) => fitting[i]);
}

/**
 * Computes relocation utility delta:
 * \Delta U = 1.5 * max(0, t_start(old) - t_start(new))
 *          + 1.0 * (\sigma_concert^new - \sigma_concert^old)
 *          - 1.2 * max(0, T_walk^new - T_walk^old)
 */
export function computeRelocationUtilityDelta(params: {
  crew: CrewProfile;
  fromSession: SessionSlot;
  fromEval: SlotFeasibilityEvaluation;
  toSession: SessionSlot;
  toEval: SlotFeasibilityEvaluation;
}): { allowed: boolean; utilityDelta: number; reasonRo?: string } {
  const { crew, fromSession, fromEval, toSession, toEval } = params;

  if (crew.flexibility === 'STRICT') {
    return {
      allowed: false,
      utilityDelta: -999,
      reasonRo: 'Grupul are preferința STRICT (nu dorește mutări).',
    };
  }

  if (
    crew.flexibility === 'EARLIER_PREFERRED' &&
    toSession.startMin >= fromSession.startMin
  ) {
    return {
      allowed: false,
      utilityDelta: -1,
      reasonRo: `Grupul acceptă doar sesiuni mai devreme decât ${fromSession.startHHMM}.`,
    };
  }

  const earlierGain =
    1.5 * Math.max(0, fromSession.startMin - toSession.startMin);
  const concertSlackGain =
    toEval.concertMarginMin !== null && fromEval.concertMarginMin !== null
      ? 1.0 * (toEval.concertMarginMin - fromEval.concertMarginMin)
      : 0;
  const extraWalkPenalty =
    1.2 * Math.max(0, toEval.totalWalkMinutes - fromEval.totalWalkMinutes);

  const rawDelta = earlierGain + concertSlackGain - extraWalkPenalty;
  const utilityDelta = Math.round(rawDelta * 100) / 100;

  if (utilityDelta <= 0) {
    return {
      allowed: false,
      utilityDelta,
      reasonRo: `Utilitate negativă sau nulă (ΔU = ${utilityDelta.toFixed(1)} <= 0).`,
    };
  }

  return { allowed: true, utilityDelta };
}

export function refreshClockLineupAndSessions(
  state: FestivalStateSnapshot,
  nowMs: number,
): void {
  state.serverNowMs = nowMs;
  state.effectiveClockMin = computeEffectiveFestivalMinutes(state.clock, nowMs);
  state.effectiveClockHHMM = formatFestivalMinutes(state.effectiveClockMin);
  state.effectiveLineup = computeEffectiveLineup(state.stageOverrides);

  for (const sess of Object.values(state.sessions)) {
    if (sess.status === 'CANCELLED') continue;
    if (state.effectiveClockMin >= sess.endMin) {
      sess.status = 'COMPLETED';
    } else if (state.effectiveClockMin >= sess.startMin) {
      sess.status = 'IN_PROGRESS';
    } else {
      sess.status = 'OPEN';
    }
  }
}

export function withdrawPendingEscrow(
  state: FestivalStateSnapshot,
  escrow: SwapEscrow,
  newStatus: SwapEscrow['status'],
  reasonRo: string,
): void {
  escrow.status = newStatus;
  escrow.statusReasonRo = reasonRo;

  for (const hop of escrow.hops) {
    if (hop.fromBookingId) {
      const bk = state.bookings[hop.fromBookingId];
      if (bk && bk.escrowLockId === escrow.id) {
        bk.escrowLockId = null;
      }
    }
  }

  for (const reqId of escrow.standbyRequestIds) {
    const req = state.standbyRequests[reqId];
    if (req && req.status === 'OFFER_PENDING') {
      req.status = 'WAITING';
      req.lastDiagnosticReason = reasonRo;
    }
  }
}

/**
 * Re-validates all active bookings and pending escrows against current effective clock,
 * stage delays / concert overrides, and walk-in capacity.
 * - Unsafe pending escrows are withdrawn safely while preserving every original booking untouched!
 * - Endangered confirmed bookings receive a non-destructive scheduleWarningRo.
 */
export function reconcileActiveBookingsAndEscrows(
  state: FestivalStateSnapshot,
  nowMs: number,
): boolean {
  let mutated = false;
  refreshClockLineupAndSessions(state, nowMs);

  // 1. Validate or expire all PENDING escrows
  for (const escrow of Object.values(state.swapEscrows)) {
    if (escrow.status !== 'PENDING') continue;

    if (nowMs >= escrow.expiresAtMs) {
      withdrawPendingEscrow(
        state,
        escrow,
        'EXPIRED',
        'Oferta de schimb a expirat (90s) — rezervările inițiale au rămas neschimbate.',
      );
      mutated = true;
      continue;
    }

    const vacatingSet = new Set(
      escrow.hops
        .map((h) => h.fromBookingId)
        .filter((id): id is string => Boolean(id)),
    );

    let failedStatus: SwapEscrow['status'] | null = null;
    let failedReason = '';

    for (const hop of escrow.hops) {
      if (hop.fromBookingId) {
        const origBk = state.bookings[hop.fromBookingId];
        if (!origBk || origBk.status !== 'CONFIRMED') {
          failedStatus = 'INVALIDATED_BY_SCHEDULE';
          failedReason = `Rezervarea inițială a grupului ${hop.crewName} nu mai este activă.`;
          break;
        }
      }

      const crew = state.crews[hop.crewId];
      const toSession = state.sessions[hop.toSessionId];
      if (!crew || !toSession) {
        failedStatus = 'INVALIDATED_BY_SCHEDULE';
        failedReason = 'Sesiunea propusă nu mai este disponibilă.';
        break;
      }

      const ev = verifySlotFeasibility({
        crew,
        session: toSession,
        venues: state.venues,
        bookings: state.bookings,
        sessions: state.sessions,
        swapEscrows: state.swapEscrows,
        effectiveClockMin: state.effectiveClockMin,
        effectiveLineup: state.effectiveLineup,
        vacatingBookingIds: vacatingSet,
        ignoreEscrowId: escrow.id,
        computeRelaxations: false,
      });

      if (!ev.feasible) {
        failedStatus =
          ev.failureCode === 'CAPACITY'
            ? 'WITHDRAWN_BY_WALKIN'
            : 'INVALIDATED_BY_SCHEDULE';
        failedReason =
          ev.reasonRo ??
          `Modificare de orar: oferta pentru ${hop.crewName} nu mai respectă marja de siguranță.`;
        break;
      }

      // Refresh live margins on the hop in case minor shifts occurred that remain feasible
      hop.walkMinutesToVenue = ev.walkMinutesToSession;
      hop.arrivalMinAtVenue = ev.arriveAtSessionMin;
      hop.cutoffMarginMin = ev.cutoffMarginMin;
      hop.arrivalMinAtNextStage = ev.arriveAtNextStageMin;
      hop.concertMarginMin = ev.concertMarginMin;
      hop.nextStageName = ev.nextStage;
    }

    if (failedStatus) {
      withdrawPendingEscrow(state, escrow, failedStatus, failedReason);
      mutated = true;
    }
  }

  // 2. Refresh scheduleWarningRo on all CONFIRMED bookings
  for (const bk of Object.values(state.bookings)) {
    if (bk.status !== 'CONFIRMED') continue;
    const crew = state.crews[bk.crewId];
    const sess = state.sessions[bk.sessionId];
    if (!crew || !sess) continue;

    // Only check onward/departure conflict if session hasn't already finished
    if (state.effectiveClockMin >= sess.endMin) {
      if (bk.scheduleWarningRo !== null) {
        bk.scheduleWarningRo = null;
        mutated = true;
      }
      continue;
    }

    const ev = verifySlotFeasibility({
      crew,
      session: sess,
      venues: state.venues,
      bookings: state.bookings,
      sessions: state.sessions,
      effectiveClockMin: Math.min(state.effectiveClockMin, sess.checkInCutoffMin),
      effectiveLineup: state.effectiveLineup,
      vacatingBookingIds: new Set([bk.id]),
      computeRelaxations: false,
    });

    const nextWarn = ev.temporallyAndGroupCapFeasible ? null : ev.reasonRo;
    if (bk.scheduleWarningRo !== nextWarn) {
      bk.scheduleWarningRo = nextWarn;
      mutated = true;
    }
  }

  state.kpiSummary = computeFestivalKpiSummary({
    sessions: state.sessions,
    bookings: state.bookings,
    checkIns: state.checkIns,
    duplicateScansBlockedCount: state.duplicateScansBlockedCount,
  });

  return mutated;
}

/**
 * Atomically commits a SwapEscrow once all participating hops have ACCEPTED,
 * re-verifying every hop at commit time before superseding any original pass!
 */
export function commitSwapEscrow(
  state: FestivalStateSnapshot,
  escrowId: string,
  nowMs: number,
): { committed: boolean; reasonRo: string } {
  refreshClockLineupAndSessions(state, nowMs);
  const escrow = state.swapEscrows[escrowId];
  if (!escrow || escrow.status !== 'PENDING') {
    return {
      committed: false,
      reasonRo: 'Oferta nu mai este activă.',
    };
  }

  if (!escrow.hops.every((h) => h.consent === 'ACCEPTED')) {
    return {
      committed: false,
      reasonRo: 'Așteptăm confirmarea tuturor grupurilor implicate.',
    };
  }

  const vacatingSet = new Set(
    escrow.hops
      .map((h) => h.fromBookingId)
      .filter((id): id is string => Boolean(id)),
  );

  // Full commit-time re-verification of every hop
  for (const hop of escrow.hops) {
    if (hop.fromBookingId) {
      const orig = state.bookings[hop.fromBookingId];
      if (!orig || orig.status !== 'CONFIRMED') {
        const reason = `Rezervarea grupului ${hop.crewName} nu mai este activă.`;
        withdrawPendingEscrow(state, escrow, 'INVALIDATED_BY_SCHEDULE', reason);
        return { committed: false, reasonRo: reason };
      }
    }

    const crew = state.crews[hop.crewId];
    const toSession = state.sessions[hop.toSessionId];
    if (!crew || !toSession) {
      const reason = 'Sesiunea țintă nu mai este disponibilă.';
      withdrawPendingEscrow(state, escrow, 'INVALIDATED_BY_SCHEDULE', reason);
      return { committed: false, reasonRo: reason };
    }

    const ev = verifySlotFeasibility({
      crew,
      session: toSession,
      venues: state.venues,
      bookings: state.bookings,
      sessions: state.sessions,
      swapEscrows: state.swapEscrows,
      effectiveClockMin: state.effectiveClockMin,
      effectiveLineup: state.effectiveLineup,
      vacatingBookingIds: vacatingSet,
      ignoreEscrowId: escrow.id,
      computeRelaxations: false,
    });

    if (!ev.feasible) {
      const failStatus =
        ev.failureCode === 'CAPACITY'
          ? 'WITHDRAWN_BY_WALKIN'
          : 'INVALIDATED_BY_SCHEDULE';
      const reason =
        ev.reasonRo ??
        'Condițiile de timp sau capacitate s-au schimbat înainte de confirmarea finală. Rezervările inițiale rămân valabile.';
      withdrawPendingEscrow(state, escrow, failStatus, reason);
      return { committed: false, reasonRo: reason };
    }
  }

  // All hops verified! Execute atomic swap commit:
  const venueById = new Map(state.venues.map((v) => [v.id, v]));
  const newBookingIds: string[] = [];

  for (const hop of escrow.hops) {
    const toSession = state.sessions[hop.toSessionId];
    const toVenue = venueById.get(toSession.venueId);
    const prefix = toVenue?.passPrefix ?? 'PAS';
    const freshCode = mintUniqueBookingPassCode(prefix, state.issuedPassCodes);
    const newBookingId = generateCoreId('bk');

    let source: BookingPass['source'] =
      escrow.relocatingHopCount >= 1 ? 'DYNAMIC_SWAP' : 'DIRECT_STANDBY';

    if (hop.role === 'RELOCATING_BOOKING' && hop.fromBookingId) {
      const oldBk = state.bookings[hop.fromBookingId];
      if (oldBk) {
        source = oldBk.source;
        oldBk.status = 'SUPERSEDED_BY_SWAP';
        oldBk.escrowLockId = null;
        oldBk.replacedByPassCode = freshCode;
      }
    }

    const createdBk: BookingPass = {
      id: newBookingId,
      passCode: freshCode,
      sessionId: toSession.id,
      venueId: toSession.venueId,
      venueName: toSession.venueName,
      crewId: hop.crewId,
      partySize: hop.partySize,
      status: 'CONFIRMED',
      source,
      createdAtMin: state.effectiveClockMin,
      createdAtMs: nowMs,
      escrowLockId: null,
      scheduleWarningRo: null,
      replacedByPassCode: null,
    };

    state.bookings[newBookingId] = createdBk;
    newBookingIds.push(newBookingId);

    if (
      hop.role === 'STANDBY_INCOMING' &&
      escrow.relocatingHopCount >= 1 &&
      toVenue
    ) {
      toVenue.kpis.standbySwapRecovered += hop.partySize;
      toVenue.updatedAtMs = nowMs;
    }
  }

  for (const reqId of escrow.standbyRequestIds) {
    const req = state.standbyRequests[reqId];
    if (req) {
      req.status = 'FULFILLED';
      req.lastDiagnosticReason = 'Loc alocat și confirmat!';
    }
  }

  escrow.status = 'COMMITTED';
  escrow.statusReasonRo = 'Schimb confirmat atomic de toate grupurile.';
  escrow.committedBookingIds = newBookingIds;

  state.kpiSummary = computeFestivalKpiSummary({
    sessions: state.sessions,
    bookings: state.bookings,
    checkIns: state.checkIns,
    duplicateScansBlockedCount: state.duplicateScansBlockedCount,
  });

  return {
    committed: true,
    reasonRo: 'Locul nou a fost confirmat și biletul a fost actualizat!',
  };
}

function appendSolverTrace(
  state: FestivalStateSnapshot,
  trace: SolverDecisionTrace,
): void {
  state.solverTraces.unshift(trace);
  if (state.solverTraces.length > MAX_SOLVER_TRACES) {
    state.solverTraces.length = MAX_SOLVER_TRACES;
  }
}

function formatSessionLabel(sess: SessionSlot): string {
  return `${sess.venueName} ${sess.startHHMM}–${sess.endHHMM}`;
}

function requestMatchesSession(req: StandbyRequest, sess: SessionSlot): boolean {
  if (req.equivalenceGroup !== sess.equivalenceGroup) return false;
  if (
    req.acceptableVenueIds.length > 0 &&
    !req.acceptableVenueIds.includes(sess.venueId)
  ) {
    return false;
  }
  if (sess.startMin < req.earliestStartMin) return false;
  if (sess.endMin > req.latestEndMin) return false;
  return true;
}

export interface RunRedistributionOptions {
  trigger: string;
  nowMs: number;
  focusSessionId?: string;
  focusEquivalenceGroup?: string;
  walkInSeatsJustAdded?: number;
}

/**
 * Executes the full hybrid redistribution pass:
 * 1. Reconciles active bookings & pending escrows against live clock/schedule/walk-ins.
 * 2. Tier 0: Walk-in priority + exact 0/1 knapsack direct standby bin-packing (never splitting groups).
 * 3. Tier 1..3: Bounded cycle-free augmenting relocation chain search (1 <= k <= 3 hops) across equivalence groups.
 * 4. Emits an inspectable SolverDecisionTrace.
 */
export function runRedistributionSolver(
  state: FestivalStateSnapshot,
  options: RunRedistributionOptions,
): { createdEscrows: SwapEscrow[]; trace: SolverDecisionTrace | null } {
  const {
    trigger,
    nowMs,
    focusSessionId,
    focusEquivalenceGroup,
    walkInSeatsJustAdded = 0,
  } = options;

  reconcileActiveBookingsAndEscrows(state, nowMs);

  const createdEscrows: SwapEscrow[] = [];
  const tier0DirectMatches: SolverDecisionTrace['tier0DirectMatches'] = [];
  const prunedMap = new Map<string, SolverPrunedCandidate>();
  let evaluatedEdgesCount = 0;

  const focusSession = focusSessionId
    ? state.sessions[focusSessionId] ?? null
    : null;

  // Identify crews that already hold a PENDING escrow or an active CONFIRMED booking per equivalenceGroup
  const crewsInPendingEscrow = new Set<string>();
  for (const esc of Object.values(state.swapEscrows)) {
    if (esc.status !== 'PENDING') continue;
    for (const hop of esc.hops) {
      crewsInPendingEscrow.add(hop.crewId);
    }
  }

  const activeEquivBookingsByCrew = new Map<string, Set<string>>();
  for (const bk of Object.values(state.bookings)) {
    if (bk.status !== 'CONFIRMED' && bk.status !== 'CHECKED_IN') continue;
    const sess = state.sessions[bk.sessionId];
    if (!sess) continue;
    let set = activeEquivBookingsByCrew.get(bk.crewId);
    if (!set) {
      set = new Set();
      activeEquivBookingsByCrew.set(bk.crewId, set);
    }
    set.add(sess.equivalenceGroup);
  }

  const waitingStandbyList = Object.values(state.standbyRequests)
    .filter(
      (r) =>
        r.status === 'WAITING' &&
        !crewsInPendingEscrow.has(r.crewId) &&
        Boolean(state.crews[r.crewId]) &&
        !activeEquivBookingsByCrew.get(r.crewId)?.has(r.equivalenceGroup),
    )
    .sort((a, b) => a.createdAtMs - b.createdAtMs);

  const openSessions = Object.values(state.sessions)
    .filter(
      (s) => s.status === 'OPEN' && state.effectiveClockMin <= s.checkInCutoffMin,
    )
    .sort((a, b) => a.startMin - b.startMin || a.id.localeCompare(b.id));

  // Fast path when walk-ins just consumed open seats
  if (trigger === 'WALK_IN_INTAKE' && focusSession) {
    const remAfterWalkIn = getRemainingSessionSeats({
      session: focusSession,
      bookings: state.bookings,
      swapEscrows: state.swapEscrows,
    });
    if (remAfterWalkIn === 0) {
      const traceId = generateCoreId('trc');
      const walkInTrace: SolverDecisionTrace = {
        id: traceId,
        createdAtMs: nowMs,
        trigger,
        festivalTimeMin: state.effectiveClockMin,
        festivalTimeHHMM: state.effectiveClockHHMM,
        openSessionId: focusSession.id,
        openSessionLabel: formatSessionLabel(focusSession),
        equivalenceGroup: focusSession.equivalenceGroup,
        walkInSeatsConsumed:
          walkInSeatsJustAdded || focusSession.walkInSpotsTaken,
        tier0DirectMatches: [],
        evaluatedEdgesCount: 0,
        prunedCandidates: [],
        selectedChain: null,
        netSeatsRecovered: 0,
        noteRo: `Walk-in prioritar: ${walkInSeatsJustAdded || focusSession.walkInSpotsTaken} locuri ocupate fizic la intrare (${formatSessionLabel(focusSession)}). 0 vizite revendicate prin redistribuire/swap.`,
      };
      appendSolverTrace(state, walkInTrace);
      return { createdEscrows: [], trace: walkInTrace };
    }
  }

  if (waitingStandbyList.length === 0) {
    if (focusSession || walkInSeatsJustAdded > 0) {
      const traceId = generateCoreId('trc');
      const idleTrace: SolverDecisionTrace = {
        id: traceId,
        createdAtMs: nowMs,
        trigger,
        festivalTimeMin: state.effectiveClockMin,
        festivalTimeHHMM: state.effectiveClockHHMM,
        openSessionId: focusSession?.id ?? null,
        openSessionLabel: focusSession ? formatSessionLabel(focusSession) : null,
        equivalenceGroup: focusSession?.equivalenceGroup ?? null,
        walkInSeatsConsumed: walkInSeatsJustAdded,
        tier0DirectMatches: [],
        evaluatedEdgesCount: 0,
        prunedCandidates: [],
        selectedChain: null,
        netSeatsRecovered: 0,
        noteRo:
          walkInSeatsJustAdded > 0
            ? `Walk-in înregistrat (${walkInSeatsJustAdded} pers.); niciun grup în așteptare pe Standby (0 swap-uri).`
            : 'Loc disponibil detectat, dar nu există cereri Standby în așteptare.',
      };
      appendSolverTrace(state, idleTrace);
      return { createdEscrows: [], trace: idleTrace };
    }
    return { createdEscrows: [], trace: null };
  }

  const recordPruned = (cand: SolverPrunedCandidate) => {
    const key = `${cand.crewId}::${cand.targetSessionId}`;
    if (!prunedMap.has(key) && prunedMap.size < 24) {
      prunedMap.set(key, cand);
    }
  };

  // =========================================================================
  // STEP 1 — Tier 0: Direct Standby Group-Preserving 0/1 Knapsack Bin-Packing
  // =========================================================================
  for (const s0 of openSessions) {
    const remSeats = getRemainingSessionSeats({
      session: s0,
      bookings: state.bookings,
      swapEscrows: state.swapEscrows,
    });
    if (remSeats <= 0) continue;

    const matchingRequests = waitingStandbyList.filter(
      (req) =>
        req.status === 'WAITING' &&
        !crewsInPendingEscrow.has(req.crewId) &&
        requestMatchesSession(req, s0),
    );
    if (matchingRequests.length === 0) continue;

    const feasibleItems: KnapsackItem[] = [];
    matchingRequests.forEach((req, idx) => {
      const crew = state.crews[req.crewId];
      if (!crew) return;
      evaluatedEdgesCount += 1;
      const ev = verifySlotFeasibility({
        crew,
        session: s0,
        venues: state.venues,
        bookings: state.bookings,
        sessions: state.sessions,
        swapEscrows: state.swapEscrows,
        effectiveClockMin: state.effectiveClockMin,
        effectiveLineup: state.effectiveLineup,
        computeRelaxations: false,
      });

      if (ev.feasible) {
        feasibleItems.push({
          request: req,
          crew,
          evaluation: ev,
          ageRank: idx + 1,
        });
      } else if (ev.failureCode) {
        recordPruned({
          crewId: crew.id,
          crewName: crew.name,
          targetSessionId: s0.id,
          targetSessionLabel: formatSessionLabel(s0),
          failureCode: ev.failureCode,
          deficitMinutes: ev.deficitMinutes,
          detailRo: ev.reasonRo ?? 'Incompatibil cu sesiunea deschisă.',
        });
        req.lastDiagnosticReason =
          ev.reasonRo ?? 'Sesiunea deschisă nu se încadrează în program.';
      }
    });

    if (feasibleItems.length === 0) continue;

    const packedWinners = solveStandbyKnapsack(remSeats, feasibleItems);
    for (const winner of packedWinners) {
      const traceId = generateCoreId('trc');
      const escrowId = generateCoreId('esc');
      const isAmbient =
        winner.crew.controlMode === 'AMBIENT_SIMULATED' &&
        state.opsConfig.ambientAutoResponse;

      const hop: SwapHop = {
        crewId: winner.crew.id,
        crewName: winner.crew.name,
        role: 'STANDBY_INCOMING',
        fromBookingId: null,
        fromSessionId: null,
        fromSessionLabel: null,
        toSessionId: s0.id,
        toVenueId: s0.venueId,
        toVenueName: s0.venueName,
        toSessionStartHHMM: s0.startHHMM,
        toSessionEndHHMM: s0.endHHMM,
        partySize: winner.request.partySize,
        utilityDeltaScore: 10,
        walkMinutesToVenue: winner.evaluation.walkMinutesToSession,
        arrivalMinAtVenue: winner.evaluation.arriveAtSessionMin,
        cutoffMarginMin: winner.evaluation.cutoffMarginMin,
        arrivalMinAtNextStage: winner.evaluation.arriveAtNextStageMin,
        concertMarginMin: winner.evaluation.concertMarginMin,
        nextStageName: winner.evaluation.nextStage,
        consent: 'PENDING',
        respondedAtMs: null,
        ambientRespondAfterMs: isAmbient
          ? nowMs + AMBIENT_AUTO_RESPONSE_DELAY_MS
          : null,
      };

      const escrow: SwapEscrow = {
        id: escrowId,
        equivalenceGroup: s0.equivalenceGroup,
        kind: 'DIRECT_STANDBY',
        status: 'PENDING',
        statusReasonRo: null,
        createdAtMs: nowMs,
        expiresAtMs: nowMs + ESCROW_TTL_MS,
        hops: [hop],
        standbyRequestIds: [winner.request.id],
        relocatingHopCount: 0,
        recoveredSeats: winner.request.partySize,
        traceId,
        committedBookingIds: [],
        chainSignature: `direct:${s0.id}:${winner.request.id}`,
      };

      state.swapEscrows[escrowId] = escrow;
      winner.request.status = 'OFFER_PENDING';
      winner.request.lastDiagnosticReason = `Loc disponibil găsit la ${formatSessionLabel(s0)} — așteaptă confirmare.`;
      crewsInPendingEscrow.add(winner.crew.id);
      createdEscrows.push(escrow);
      tier0DirectMatches.push({
        crewId: winner.crew.id,
        crewName: winner.crew.name,
        sessionId: s0.id,
        sessionLabel: formatSessionLabel(s0),
        partySize: winner.request.partySize,
      });
    }
  }

  // =========================================================================
  // STEP 2 — Bounded Augmenting Relocation Graph Search (1 <= k <= 3 Hops)
  // =========================================================================
  interface RelocationHopDraft {
    booking: BookingPass;
    crew: CrewProfile;
    fromSession: SessionSlot;
    toSession: SessionSlot;
    toEval: SlotFeasibilityEvaluation;
    utilityDelta: number;
  }

  interface AugmentingChainCandidate {
    equivalenceGroup: string;
    rootSession: SessionSlot;
    relocations: RelocationHopDraft[];
    standbyWinners: KnapsackItem[];
    targetStandbySession: SessionSlot;
    recoveredSeats: number;
    hopCount: number;
    totalUtility: number;
    oldestStandbyMs: number;
    signature: string;
  }

  const declinedSet = new Set(state.declinedChainSignatures);
  const stillWaitingByGroup = new Map<string, StandbyRequest[]>();

  for (const req of waitingStandbyList) {
    if (req.status !== 'WAITING' || crewsInPendingEscrow.has(req.crewId)) {
      continue;
    }
    let arr = stillWaitingByGroup.get(req.equivalenceGroup);
    if (!arr) {
      arr = [];
      stillWaitingByGroup.set(req.equivalenceGroup, arr);
    }
    arr.push(req);
  }

  let selectedChainTraceInfo: SolverDecisionTrace['selectedChain'] = null;
  let totalSwapSeatsProposed = 0;

  for (const [equivGroup, groupWaiting] of stillWaitingByGroup.entries()) {
    const groupRootSessions = openSessions.filter((s) => {
      if (s.equivalenceGroup !== equivGroup) return false;
      const rem = getRemainingSessionSeats({
        session: s,
        bookings: state.bookings,
        swapEscrows: state.swapEscrows,
      });
      return rem > 0;
    });

    if (groupRootSessions.length === 0) {
      // Update waiting diagnostics when all sessions are currently full
      for (const req of groupWaiting) {
        if (!req.lastDiagnosticReason) {
          req.lastDiagnosticReason =
            'Toate sesiunile compatibile sunt ocupate — monitorizăm eliberările și rocadele posibile.';
        }
      }
      continue;
    }

    const candidateBookings = Object.values(state.bookings).filter((bk) => {
      if (bk.status !== 'CONFIRMED' || bk.escrowLockId !== null) return false;
      if (crewsInPendingEscrow.has(bk.crewId)) return false;
      const sess = state.sessions[bk.sessionId];
      if (!sess || sess.equivalenceGroup !== equivGroup) return false;
      if (sess.status !== 'OPEN' || state.effectiveClockMin > sess.checkInCutoffMin) {
        return false;
      }
      return Boolean(state.crews[bk.crewId]);
    });

    // Precompute baseline evaluation for each candidate booking on its current session
    const baselineEvalByBookingId = new Map<string, SlotFeasibilityEvaluation>();
    for (const bk of candidateBookings) {
      const crew = state.crews[bk.crewId]!;
      const fromSess = state.sessions[bk.sessionId]!;
      baselineEvalByBookingId.set(
        bk.id,
        verifySlotFeasibility({
          crew,
          session: fromSess,
          venues: state.venues,
          bookings: state.bookings,
          sessions: state.sessions,
          swapEscrows: state.swapEscrows,
          effectiveClockMin: state.effectiveClockMin,
          effectiveLineup: state.effectiveLineup,
          vacatingBookingIds: new Set([bk.id]),
          computeRelaxations: false,
        }),
      );
    }

    const allChains: AugmentingChainCandidate[] = [];

    const dfs = (
      rootSession: SessionSlot,
      openTargetSession: SessionSlot,
      openSeatsInTarget: number,
      chainSoFar: RelocationHopDraft[],
      visitedSessionIds: ReadonlySet<string>,
      visitedCrewIds: ReadonlySet<string>,
      vacatingBookingIds: ReadonlySet<string>,
    ) => {
      if (chainSoFar.length >= MAX_AUGMENTING_HOPS) return;

      for (const bk of candidateBookings) {
        if (visitedSessionIds.has(bk.sessionId)) continue;
        if (visitedCrewIds.has(bk.crewId)) continue;

        const crew = state.crews[bk.crewId]!;
        const fromSession = state.sessions[bk.sessionId]!;
        evaluatedEdgesCount += 1;

        if (crew.flexibility === 'STRICT') {
          recordPruned({
            crewId: crew.id,
            crewName: crew.name,
            targetSessionId: openTargetSession.id,
            targetSessionLabel: formatSessionLabel(openTargetSession),
            failureCode: 'STRICT_LOCKED',
            deficitMinutes: 0,
            detailRo: `${crew.name} are modul STRICT activat.`,
          });
          continue;
        }

        if (bk.partySize > openSeatsInTarget) {
          recordPruned({
            crewId: crew.id,
            crewName: crew.name,
            targetSessionId: openTargetSession.id,
            targetSessionLabel: formatSessionLabel(openTargetSession),
            failureCode: 'CAPACITY',
            deficitMinutes: bk.partySize - openSeatsInTarget,
            detailRo: `${crew.name} are ${bk.partySize} pers., dar ${formatSessionLabel(openTargetSession)} are ${openSeatsInTarget} locuri libere.`,
          });
          continue;
        }

        const nextVacating = new Set(vacatingBookingIds);
        nextVacating.add(bk.id);

        const toEval = verifySlotFeasibility({
          crew,
          session: openTargetSession,
          venues: state.venues,
          bookings: state.bookings,
          sessions: state.sessions,
          swapEscrows: state.swapEscrows,
          effectiveClockMin: state.effectiveClockMin,
          effectiveLineup: state.effectiveLineup,
          vacatingBookingIds: nextVacating,
          computeRelaxations: false,
        });

        if (!toEval.feasible) {
          if (toEval.failureCode) {
            recordPruned({
              crewId: crew.id,
              crewName: crew.name,
              targetSessionId: openTargetSession.id,
              targetSessionLabel: formatSessionLabel(openTargetSession),
              failureCode: toEval.failureCode,
              deficitMinutes: toEval.deficitMinutes,
              detailRo: toEval.reasonRo ?? 'Incompatibil cu mutarea propusă.',
            });
          }
          continue;
        }

        const fromEval = baselineEvalByBookingId.get(bk.id)!;
        const util = computeRelocationUtilityDelta({
          crew,
          fromSession,
          fromEval,
          toSession: openTargetSession,
          toEval,
        });

        if (!util.allowed) {
          recordPruned({
            crewId: crew.id,
            crewName: crew.name,
            targetSessionId: openTargetSession.id,
            targetSessionLabel: formatSessionLabel(openTargetSession),
            failureCode: 'NEGATIVE_UTILITY',
            deficitMinutes: 0,
            detailRo:
              util.reasonRo ??
              `Mutarea ${formatSessionLabel(fromSession)} → ${formatSessionLabel(openTargetSession)} nu avantajează grupul ${crew.name}.`,
          });
          continue;
        }

        const nextChain: RelocationHopDraft[] = [
          ...chainSoFar,
          {
            booking: bk,
            crew,
            fromSession,
            toSession: openTargetSession,
            toEval,
            utilityDelta: util.utilityDelta,
          },
        ];

        const nextVisitedSessions = new Set(visitedSessionIds);
        nextVisitedSessions.add(fromSession.id);

        const nextVisitedCrews = new Set(visitedCrewIds);
        nextVisitedCrews.add(crew.id);

        // Vacating `bk` from `fromSession` opens seats in `fromSession`!
        const seatsNowInVacated = getRemainingSessionSeats({
          session: fromSession,
          bookings: state.bookings,
          swapEscrows: state.swapEscrows,
          vacatingBookingIds: nextVacating,
        });

        const seatsWithoutVacating = getRemainingSessionSeats({
          session: fromSession,
          bookings: state.bookings,
          swapEscrows: state.swapEscrows,
          vacatingBookingIds,
        });

        // Check if waiting standby crews can pack into `fromSession`
        const standbyKnapsackItems: KnapsackItem[] = [];
        groupWaiting.forEach((req, idx) => {
          if (req.status !== 'WAITING') return;
          if (nextVisitedCrews.has(req.crewId)) return;
          if (!requestMatchesSession(req, fromSession)) return;

          const stbCrew = state.crews[req.crewId];
          if (!stbCrew) return;

          evaluatedEdgesCount += 1;
          const stbEval = verifySlotFeasibility({
            crew: stbCrew,
            session: fromSession,
            venues: state.venues,
            bookings: state.bookings,
            sessions: state.sessions,
            swapEscrows: state.swapEscrows,
            effectiveClockMin: state.effectiveClockMin,
            effectiveLineup: state.effectiveLineup,
            vacatingBookingIds: nextVacating,
            computeRelaxations: false,
          });

          if (stbEval.feasible) {
            standbyKnapsackItems.push({
              request: req,
              crew: stbCrew,
              evaluation: stbEval,
              ageRank: idx + 1,
            });
          } else if (stbEval.failureCode) {
            recordPruned({
              crewId: stbCrew.id,
              crewName: stbCrew.name,
              targetSessionId: fromSession.id,
              targetSessionLabel: formatSessionLabel(fromSession),
              failureCode: stbEval.failureCode,
              deficitMinutes: stbEval.deficitMinutes,
              detailRo: stbEval.reasonRo ?? 'Incompatibil cu slotul eliberat.',
            });
          }
        });

        if (standbyKnapsackItems.length > 0) {
          const packedWithVacate = solveStandbyKnapsack(
            seatsNowInVacated,
            standbyKnapsackItems,
          );
          const packedWithoutVacate = solveStandbyKnapsack(
            seatsWithoutVacating,
            standbyKnapsackItems,
          );
          const seatsWith = packedWithVacate.reduce(
            (sum, i) => sum + i.request.partySize,
            0,
          );
          const seatsWithout = packedWithoutVacate.reduce(
            (sum, i) => sum + i.request.partySize,
            0,
          );

          if (seatsWith > seatsWithout && packedWithVacate.length > 0) {
            const sig = [
              ...nextChain.map(
                (h) => `${h.booking.id}->${h.toSession.id}`,
              ),
              ...packedWithVacate.map(
                (w) => `stb:${w.request.id}->${fromSession.id}`,
              ),
            ].join('|');

            if (!declinedSet.has(sig)) {
              const totalUtility =
                Math.round(
                  nextChain.reduce((s, h) => s + h.utilityDelta, 0) * 100,
                ) / 100;
              const oldestStandbyMs = Math.min(
                ...packedWithVacate.map((w) => w.request.createdAtMs),
              );

              allChains.push({
                equivalenceGroup: equivGroup,
                rootSession,
                relocations: nextChain,
                standbyWinners: packedWithVacate,
                targetStandbySession: fromSession,
                recoveredSeats: seatsWith,
                hopCount: nextChain.length,
                totalUtility,
                oldestStandbyMs,
                signature: sig,
              });
            }
          }
        }

        // Continue DFS to depth k + 1 (up to MAX_AUGMENTING_HOPS = 3)
        if (nextChain.length < MAX_AUGMENTING_HOPS && seatsNowInVacated > 0) {
          dfs(
            rootSession,
            fromSession,
            seatsNowInVacated,
            nextChain,
            nextVisitedSessions,
            nextVisitedCrews,
            nextVacating,
          );
        }
      }
    };

    for (const rootSess of groupRootSessions) {
      const rootSeats = getRemainingSessionSeats({
        session: rootSess,
        bookings: state.bookings,
        swapEscrows: state.swapEscrows,
      });
      if (rootSeats <= 0) continue;

      dfs(
        rootSess,
        rootSess,
        rootSeats,
        [],
        new Set([rootSess.id]),
        new Set(),
        new Set(),
      );
    }

    if (allChains.length === 0) continue;

    // Rank lexicographically:
    // 1. recoveredSeats DESC
    // 2. hopCount ASC
    // 3. totalUtility DESC
    // 4. oldestStandbyMs ASC
    allChains.sort((a, b) => {
      if (b.recoveredSeats !== a.recoveredSeats) {
        return b.recoveredSeats - a.recoveredSeats;
      }
      if (a.hopCount !== b.hopCount) {
        return a.hopCount - b.hopCount;
      }
      if (b.totalUtility !== a.totalUtility) {
        return b.totalUtility - a.totalUtility;
      }
      return a.oldestStandbyMs - b.oldestStandbyMs;
    });

    const usedSessions = new Set<string>();
    const usedCrews = new Set<string>();
    const usedBookings = new Set<string>();

    for (const winning of allChains) {
      const chainSessionIds = [
        winning.rootSession.id,
        ...winning.relocations.map((r) => r.fromSession.id),
      ];
      const chainCrewIds = [
        ...winning.relocations.map((r) => r.crew.id),
        ...winning.standbyWinners.map((w) => w.crew.id),
      ];
      const chainBookingIds = winning.relocations.map((r) => r.booking.id);

      if (
        chainSessionIds.some((id) => usedSessions.has(id)) ||
        chainCrewIds.some((id) => usedCrews.has(id) || crewsInPendingEscrow.has(id)) ||
        chainBookingIds.some((id) => usedBookings.has(id))
      ) {
        continue;
      }

      chainSessionIds.forEach((id) => usedSessions.add(id));
      chainCrewIds.forEach((id) => {
        usedCrews.add(id);
        crewsInPendingEscrow.add(id);
      });
      chainBookingIds.forEach((id) => usedBookings.add(id));

      const traceId = generateCoreId('trc');
      const escrowId = generateCoreId('esc');

      const hops: SwapHop[] = [];

      for (const rel of winning.relocations) {
        const isAmbient =
          rel.crew.controlMode === 'AMBIENT_SIMULATED' &&
          state.opsConfig.ambientAutoResponse;

        hops.push({
          crewId: rel.crew.id,
          crewName: rel.crew.name,
          role: 'RELOCATING_BOOKING',
          fromBookingId: rel.booking.id,
          fromSessionId: rel.fromSession.id,
          fromSessionLabel: formatSessionLabel(rel.fromSession),
          toSessionId: rel.toSession.id,
          toVenueId: rel.toSession.venueId,
          toVenueName: rel.toSession.venueName,
          toSessionStartHHMM: rel.toSession.startHHMM,
          toSessionEndHHMM: rel.toSession.endHHMM,
          partySize: rel.booking.partySize,
          utilityDeltaScore: rel.utilityDelta,
          walkMinutesToVenue: rel.toEval.walkMinutesToSession,
          arrivalMinAtVenue: rel.toEval.arriveAtSessionMin,
          cutoffMarginMin: rel.toEval.cutoffMarginMin,
          arrivalMinAtNextStage: rel.toEval.arriveAtNextStageMin,
          concertMarginMin: rel.toEval.concertMarginMin,
          nextStageName: rel.toEval.nextStage,
          consent: 'PENDING',
          respondedAtMs: null,
          ambientRespondAfterMs: isAmbient
            ? nowMs + AMBIENT_AUTO_RESPONSE_DELAY_MS
            : null,
        });

        rel.booking.escrowLockId = escrowId;
      }

      for (const stb of winning.standbyWinners) {
        const isAmbient =
          stb.crew.controlMode === 'AMBIENT_SIMULATED' &&
          state.opsConfig.ambientAutoResponse;
        const targetSess = winning.targetStandbySession;

        hops.push({
          crewId: stb.crew.id,
          crewName: stb.crew.name,
          role: 'STANDBY_INCOMING',
          fromBookingId: null,
          fromSessionId: null,
          fromSessionLabel: null,
          toSessionId: targetSess.id,
          toVenueId: targetSess.venueId,
          toVenueName: targetSess.venueName,
          toSessionStartHHMM: targetSess.startHHMM,
          toSessionEndHHMM: targetSess.endHHMM,
          partySize: stb.request.partySize,
          utilityDeltaScore: 15,
          walkMinutesToVenue: stb.evaluation.walkMinutesToSession,
          arrivalMinAtVenue: stb.evaluation.arriveAtSessionMin,
          cutoffMarginMin: stb.evaluation.cutoffMarginMin,
          arrivalMinAtNextStage: stb.evaluation.arriveAtNextStageMin,
          concertMarginMin: stb.evaluation.concertMarginMin,
          nextStageName: stb.evaluation.nextStage,
          consent: 'PENDING',
          respondedAtMs: null,
          ambientRespondAfterMs: isAmbient
            ? nowMs + AMBIENT_AUTO_RESPONSE_DELAY_MS
            : null,
        });

        stb.request.status = 'OFFER_PENDING';
        stb.request.lastDiagnosticReason = `Rocadă ${winning.hopCount}-hop identificată spre ${formatSessionLabel(targetSess)} — în așteptarea acordului.`;
      }

      const escrow: SwapEscrow = {
        id: escrowId,
        equivalenceGroup: winning.equivalenceGroup,
        kind: 'AUGMENTING_SWAP',
        status: 'PENDING',
        statusReasonRo: null,
        createdAtMs: nowMs,
        expiresAtMs: nowMs + ESCROW_TTL_MS,
        hops,
        standbyRequestIds: winning.standbyWinners.map((w) => w.request.id),
        relocatingHopCount: winning.hopCount,
        recoveredSeats: winning.recoveredSeats,
        traceId,
        committedBookingIds: [],
        chainSignature: winning.signature,
      };

      state.swapEscrows[escrowId] = escrow;
      createdEscrows.push(escrow);
      totalSwapSeatsProposed += winning.recoveredSeats;

      if (!selectedChainTraceInfo) {
        const moveText = winning.relocations
          .map(
            (r) =>
              `${r.crew.name} (${formatSessionLabel(r.fromSession)} → ${formatSessionLabel(r.toSession)}, ΔU=+${r.utilityDelta})`,
          )
          .join(' ➔ ');
        const stbText = winning.standbyWinners
          .map(
            (w) =>
              `${w.crew.name} intră la ${formatSessionLabel(winning.targetStandbySession)} (${w.request.partySize} loc.)`,
          )
          .join(', ');
        selectedChainTraceInfo = {
          escrowId,
          hopCount: winning.hopCount,
          totalUtility: winning.totalUtility,
          recoveredSeats: winning.recoveredSeats,
          summaryRo: `${moveText} ➔ ${stbText}`,
        };
      }
    }
  }

  const directSeatsCount = tier0DirectMatches.reduce(
    (s, m) => s + m.partySize,
    0,
  );
  const traceId = selectedChainTraceInfo
    ? state.swapEscrows[selectedChainTraceInfo.escrowId]?.traceId ??
      generateCoreId('trc')
    : generateCoreId('trc');

  let noteRo = 'Evaluare completă: nicio rocadă fezabilă suplimentară în acest moment.';
  if (selectedChainTraceInfo && tier0DirectMatches.length > 0) {
    noteRo = `Alocare hibridă: ${directSeatsCount} locuri alocate direct din Standby + rocadă ${selectedChainTraceInfo.hopCount}-hop (${selectedChainTraceInfo.recoveredSeats} locuri recuperate).`;
  } else if (selectedChainTraceInfo) {
    noteRo = `Rocadă ${selectedChainTraceInfo.hopCount}-hop propusă în escrow atomic (${selectedChainTraceInfo.recoveredSeats} locuri recuperate, ΔU total +${selectedChainTraceInfo.totalUtility}).`;
  } else if (tier0DirectMatches.length > 0) {
    noteRo = `Bin-packing direct (0-hop): ${directSeatsCount} locuri oferite direct grupurilor compatibile din Standby.`;
  }

  const selectedEscrow = selectedChainTraceInfo
    ? state.swapEscrows[selectedChainTraceInfo.escrowId] ?? null
    : null;
  const resolvedEquivGroup =
    focusSession?.equivalenceGroup ??
    focusEquivalenceGroup ??
    selectedEscrow?.equivalenceGroup ??
    (tier0DirectMatches[0]
      ? state.sessions[tier0DirectMatches[0].sessionId]?.equivalenceGroup ?? null
      : null) ??
    waitingStandbyList[0]?.equivalenceGroup ??
    null;

  const matchedDirectSession = tier0DirectMatches[0]
    ? state.sessions[tier0DirectMatches[0].sessionId] ?? null
    : null;
  const selectedRootSession = selectedEscrow
    ? state.sessions[selectedEscrow.hops[0]?.toSessionId ?? ''] ?? null
    : null;
  const resolvedOpenSession =
    focusSession ?? selectedRootSession ?? matchedDirectSession ?? null;

  const trace: SolverDecisionTrace = {
    id: traceId,
    createdAtMs: nowMs,
    trigger,
    festivalTimeMin: state.effectiveClockMin,
    festivalTimeHHMM: state.effectiveClockHHMM,
    openSessionId: resolvedOpenSession?.id ?? null,
    openSessionLabel: resolvedOpenSession
      ? formatSessionLabel(resolvedOpenSession)
      : resolvedEquivGroup
        ? `Grup echivalent: ${resolvedEquivGroup}`
        : null,
    equivalenceGroup: resolvedEquivGroup,
    walkInSeatsConsumed: walkInSeatsJustAdded,
    tier0DirectMatches,
    evaluatedEdgesCount,
    prunedCandidates: Array.from(prunedMap.values()),
    selectedChain: selectedChainTraceInfo,
    netSeatsRecovered: totalSwapSeatsProposed,
    noteRo,
  };

  appendSolverTrace(state, trace);

  return { createdEscrows, trace };
}
