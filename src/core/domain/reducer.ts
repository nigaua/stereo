import {
  formatFestivalMinutes,
  isValidFestivalZone,
} from '../../data/mockVenues.js';
import { applyVenuePatch } from '../../lib/liveVenuesStore.js';
import {
  computeEffectiveFestivalMinutes,
  computeFestivalKpiSummary,
  FESTIVAL_END_MIN,
  FESTIVAL_START_MIN,
  generateCoreId,
  mintUniqueBookingPassCode,
  mintUniqueCrewJoinCode,
  PRIME_TIME_DEFAULT_MIN,
} from './clockAndLineup.js';
import {
  createColdStartFestivalState,
  createDefaultLiveFestivalState,
  generateTimetableSessions,
} from './seed.js';
import type {
  BookingPass,
  CrewProfile,
  FestivalCommand,
  FestivalCommandFailure,
  FestivalCommandResult,
  FestivalStateSnapshot,
  FlowQueuePass,
  StandbyRequest,
  VerifiedCheckIn,
} from './types.js';
import {
  resolveCrewFlowWindow,
  verifySlotFeasibility,
} from '../solver/feasibility.js';
import {
  AMBIENT_AUTO_RESPONSE_DELAY_MS,
  commitSwapEscrow,
  reconcileActiveBookingsAndEscrows,
  refreshClockLineupAndSessions,
  runRedistributionSolver,
  withdrawPendingEscrow,
} from '../solver/redistribution.js';

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function normalizeCode(raw: string): string {
  return raw.trim().replace(/^#/, '').toUpperCase();
}

function codeMatches(storedCode: string, inputCode: string): boolean {
  const s = normalizeCode(storedCode);
  const q = normalizeCode(inputCode);
  if (!q) return false;
  if (s === q) return true;
  const parts = s.split('-');
  const suffix = parts[parts.length - 1];
  return Boolean(suffix && suffix.length >= 4 && suffix === q);
}

function reconcileActiveFlowPassesInPlace(
  state: FestivalStateSnapshot,
  nowMs: number,
  targetCrewId?: string,
): void {
  const activePasses = Object.values(state.flowPasses).filter(
    (fp) =>
      fp.status === 'ACTIVE' &&
      (!targetCrewId || fp.crewId === targetCrewId),
  );
  if (activePasses.length === 0) return;

  const venueById = new Map(state.venues.map((v) => [v.id, v]));
  for (const fp of activePasses) {
    const crew = state.crews[fp.crewId];
    if (!crew) continue;

    if (fp.partySize !== crew.groupSize) {
      const delta = crew.groupSize - fp.partySize;
      for (const st of fp.stops) {
        if (st.status === 'EN_ROUTE') {
          const v = venueById.get(st.venueId);
          if (v) {
            v.virtualQueue = Math.max(0, v.virtualQueue + delta);
            v.updatedAtMs = nowMs;
          }
        }
      }
      fp.partySize = crew.groupSize;
    }

    const resolvedWin = resolveCrewFlowWindow({
      crew,
      effectiveClockMin: state.effectiveClockMin,
      effectiveLineup: state.effectiveLineup,
    });

    const shouldSyncWindow =
      Boolean(targetCrewId) ||
      fp.targetArrivalMin === null ||
      resolvedWin.targetStageArrivalMin === null ||
      Math.abs(fp.targetArrivalMin - resolvedWin.targetStageArrivalMin) <= 60;

    if (shouldSyncWindow) {
      fp.originAnchorId = resolvedWin.originAnchorId;
      fp.nextStage = resolvedWin.nextConcertSet?.stage ?? null;
      fp.targetArrivalMin = resolvedWin.targetStageArrivalMin;
      fp.usableBudgetMinutes = resolvedWin.usableBudgetMinutes;
      fp.updatedAtMs = nowMs;
    }
  }
}

/**
 * Advances festival clock, expires past-TTL escrows, and processes due AMBIENT_SIMULATED responses.
 */
export function tickFestivalStateInPlace(
  state: FestivalStateSnapshot,
  nowMs: number,
): boolean {
  let mutated = reconcileActiveBookingsAndEscrows(state, nowMs);

  if (state.opsConfig.ambientAutoResponse) {
    const pendingEscrows = Object.values(state.swapEscrows).filter(
      (e) => e.status === 'PENDING',
    );
    for (const escrow of pendingEscrows) {
      let anyAccepted = false;
      for (const hop of escrow.hops) {
        if (hop.consent !== 'PENDING') continue;
        const crew = state.crews[hop.crewId];
        if (!crew || crew.controlMode !== 'AMBIENT_SIMULATED') continue;
        if (
          hop.ambientRespondAfterMs !== null &&
          nowMs >= hop.ambientRespondAfterMs
        ) {
          hop.consent = 'ACCEPTED';
          hop.respondedAtMs = nowMs;
          anyAccepted = true;
          mutated = true;
        }
      }

      if (
        anyAccepted &&
        escrow.hops.every((h) => h.consent === 'ACCEPTED')
      ) {
        const res = commitSwapEscrow(state, escrow.id, nowMs);
        mutated = true;
        if (!res.committed) {
          runRedistributionSolver(state, {
            trigger: 'COMMIT_REVERIFY_RETRY',
            nowMs,
          });
        }
      }
    }
  }

  return mutated;
}

export function tickFestivalState(
  prevState: FestivalStateSnapshot,
  nowMs = Date.now(),
): { state: FestivalStateSnapshot; mutated: boolean } {
  const next = structuredClone(prevState);
  const mutated = tickFestivalStateInPlace(next, nowMs);
  if (mutated) {
    next.version += 1;
  }
  return { state: next, mutated };
}

function failResult(
  snapshot: FestivalStateSnapshot,
  status: number,
  error: string,
  mutated = false,
): FestivalCommandFailure {
  if (mutated) {
    snapshot.version += 1;
  }
  return {
    ok: false,
    status,
    mutated,
    error,
    snapshot,
  };
}

/**
 * Pure deterministic command reducer for FestivalStateSnapshot.
 * Safe for atomic retry inside Upstash Redis Lua CAS loops and Vite SSE transactions.
 */
export function applyFestivalCommand(
  prevState: FestivalStateSnapshot,
  command: FestivalCommand,
  nowMs = Date.now(),
): FestivalCommandResult {
  // Full resets construct fresh snapshots directly
  if (command.type === 'RESET_LIVE_FESTIVAL') {
    const fresh = createDefaultLiveFestivalState(nowMs, {
      preserveIssuedPassCodes: prevState.issuedPassCodes,
      preserveVersion: prevState.version + 1,
      forceAnchorMinutes: PRIME_TIME_DEFAULT_MIN,
    });
    return {
      ok: true,
      status: 200,
      mutated: true,
      messageRo: 'Festivalul a fost re-populat la 19:05 în modul LIVE (14 locații + orare complete).',
      snapshot: fresh,
    };
  }

  if (command.type === 'RESET_COLD_START') {
    const cold = createColdStartFestivalState(
      nowMs,
      prevState.issuedPassCodes,
      prevState.version + 1,
    );
    return {
      ok: true,
      status: 200,
      mutated: true,
      messageRo: 'Resetat la Cold Start (0/14 locații LIVE).',
      snapshot: cold,
    };
  }

  const state = structuredClone(prevState);
  let tickMutated = tickFestivalStateInPlace(state, nowMs);

  switch (command.type) {
    case 'UPSERT_CREW': {
      const requestedId = command.crewId?.trim();
      const existing = requestedId ? state.crews[requestedId] : undefined;

      if (!existing) {
        const id = requestedId || generateCoreId('crew');
        const joinCode = mintUniqueCrewJoinCode(state.issuedJoinCodes);
        const groupSize = clampInt(command.groupSize ?? 2, 1, 20);
        const bufferMinutes = clampInt(command.bufferMinutes ?? 15, 5, 30);
        const originAnchorId = isValidFestivalZone(command.originAnchorId)
          ? command.originAnchorId
          : 'ENTRY_QR';

        const created: CrewProfile = {
          id,
          joinCode,
          name: command.name?.trim() || `Grup ${joinCode}`,
          groupSize,
          originAnchorId,
          boundOriginSetId: command.boundOriginSetId ?? null,
          manualAvailableFromMin: command.manualAvailableFromMin ?? null,
          mustSeeSetIds: Array.isArray(command.mustSeeSetIds)
            ? [...new Set(command.mustSeeSetIds)]
            : [],
          targetNextSetId: command.targetNextSetId ?? null,
          bufferMinutes,
          flexibility: command.flexibility ?? 'EARLIER_PREFERRED',
          chainedFlowVenueIds: Array.isArray(command.chainedFlowVenueIds)
            ? command.chainedFlowVenueIds.slice(0, 3)
            : [],
          controlMode:
            command.claimHuman === false ? 'AMBIENT_SIMULATED' : 'HUMAN_CLAIMED',
          lastHeartbeatMs: nowMs,
          geminiInteractionId: command.geminiInteractionId ?? null,
        };

        state.crews[id] = created;
        state.version += 1;
        return {
          ok: true,
          status: 200,
          mutated: true,
          messageRo: `Profilul ${created.name} (${created.joinCode}) este pregătit.`,
          snapshot: state,
          crew: created,
        };
      }

      let scheduleAffected = false;
      if (command.name !== undefined && command.name.trim()) {
        existing.name = command.name.trim();
      }
      if (command.groupSize !== undefined) {
        const nextSize = clampInt(command.groupSize, 1, 20);
        if (nextSize !== existing.groupSize) {
          existing.groupSize = nextSize;
          scheduleAffected = true;
          for (const req of Object.values(state.standbyRequests)) {
            if (req.crewId === existing.id && req.status === 'WAITING') {
              req.partySize = nextSize;
            }
          }
        }
      }
      if (
        command.originAnchorId !== undefined &&
        isValidFestivalZone(command.originAnchorId)
      ) {
        if (existing.originAnchorId !== command.originAnchorId) {
          existing.originAnchorId = command.originAnchorId;
          scheduleAffected = true;
        }
      }
      if (command.boundOriginSetId !== undefined) {
        if (existing.boundOriginSetId !== command.boundOriginSetId) {
          existing.boundOriginSetId = command.boundOriginSetId;
          scheduleAffected = true;
        }
      }
      if (command.manualAvailableFromMin !== undefined) {
        if (existing.manualAvailableFromMin !== command.manualAvailableFromMin) {
          existing.manualAvailableFromMin = command.manualAvailableFromMin;
          scheduleAffected = true;
        }
      }
      if (command.mustSeeSetIds !== undefined) {
        existing.mustSeeSetIds = [...new Set(command.mustSeeSetIds)];
        if (
          command.boundOriginSetId === undefined &&
          existing.boundOriginSetId &&
          !existing.mustSeeSetIds.includes(existing.boundOriginSetId)
        ) {
          existing.boundOriginSetId = null;
        }
        if (command.targetNextSetId === undefined) {
          const boundSet = existing.boundOriginSetId
            ? state.effectiveLineup.find(
                (s) => s.id === existing.boundOriginSetId,
              ) ?? null
            : null;
          let effectiveDepartMin = state.effectiveClockMin;
          if (boundSet) {
            effectiveDepartMin = Math.max(
              effectiveDepartMin,
              boundSet.endMinutes,
            );
          } else {
            for (const setId of existing.mustSeeSetIds) {
              const s = state.effectiveLineup.find((item) => item.id === setId);
              if (
                s &&
                s.startMinutes <= state.effectiveClockMin &&
                s.endMinutes >= state.effectiveClockMin
              ) {
                effectiveDepartMin = Math.max(effectiveDepartMin, s.endMinutes);
              }
            }
          }
          if (typeof existing.manualAvailableFromMin === 'number') {
            effectiveDepartMin = Math.max(
              effectiveDepartMin,
              existing.manualAvailableFromMin,
            );
          }
          const upcoming = existing.mustSeeSetIds
            .map((id) => state.effectiveLineup.find((s) => s.id === id))
            .filter((s): s is NonNullable<typeof s> => Boolean(s))
            .filter(
              (s) =>
                s.id !== existing.boundOriginSetId &&
                s.startMinutes >= effectiveDepartMin &&
                s.startMinutes > state.effectiveClockMin,
            )
            .sort((a, b) => a.startMinutes - b.startMinutes);
          existing.targetNextSetId = upcoming[0]?.id ?? null;
        }
        scheduleAffected = true;
      }
      if (command.targetNextSetId !== undefined) {
        existing.targetNextSetId = command.targetNextSetId;
        scheduleAffected = true;
      }
      if (command.bufferMinutes !== undefined) {
        const nextBuf = clampInt(command.bufferMinutes, 5, 30);
        if (nextBuf !== existing.bufferMinutes) {
          existing.bufferMinutes = nextBuf;
          scheduleAffected = true;
        }
      }
      if (command.flexibility !== undefined) {
        existing.flexibility = command.flexibility;
        scheduleAffected = true;
      }
      if (command.chainedFlowVenueIds !== undefined) {
        existing.chainedFlowVenueIds = command.chainedFlowVenueIds.slice(0, 3);
        scheduleAffected = true;
      }
      if (command.geminiInteractionId !== undefined) {
        existing.geminiInteractionId = command.geminiInteractionId;
      }
      if (command.claimHuman !== false) {
        existing.controlMode = 'HUMAN_CLAIMED';
        for (const esc of Object.values(state.swapEscrows)) {
          if (esc.status !== 'PENDING') continue;
          for (const hop of esc.hops) {
            if (hop.crewId === existing.id) {
              hop.ambientRespondAfterMs = null;
            }
          }
        }
      }
      existing.lastHeartbeatMs = nowMs;

      if (scheduleAffected) {
        reconcileActiveFlowPassesInPlace(state, nowMs, existing.id);

        runRedistributionSolver(state, {
          trigger: 'CREW_PLAN_UPDATED',
          nowMs,
        });
      }

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: 'Programul grupului a fost actualizat.',
        snapshot: state,
        crew: existing,
      };
    }

    case 'JOIN_CREW_BY_CODE': {
      const raw = normalizeCode(command.joinCode);
      const normalized = raw.startsWith('NIB-') ? raw : `NIB-${raw}`;
      const match = Object.values(state.crews).find(
        (c) => normalizeCode(c.joinCode) === normalized || normalizeCode(c.joinCode) === raw,
      );
      if (!match) {
        return failResult(
          state,
          404,
          `Nu am găsit niciun grup cu codul ${command.joinCode.trim().toUpperCase()}.`,
          tickMutated,
        );
      }

      match.controlMode = 'HUMAN_CLAIMED';
      match.lastHeartbeatMs = nowMs;
      for (const esc of Object.values(state.swapEscrows)) {
        if (esc.status !== 'PENDING') continue;
        for (const hop of esc.hops) {
          if (hop.crewId === match.id) {
            hop.ambientRespondAfterMs = null;
          }
        }
      }

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: `Te-ai alăturat grupului ${match.name} (${match.joinCode}).`,
        snapshot: state,
        crew: match,
      };
    }

    case 'CLAIM_CREW': {
      const crew = state.crews[command.crewId];
      if (!crew) {
        return failResult(state, 404, 'Grupul selectat nu există.', tickMutated);
      }
      crew.controlMode = 'HUMAN_CLAIMED';
      crew.lastHeartbeatMs = nowMs;
      for (const esc of Object.values(state.swapEscrows)) {
        if (esc.status !== 'PENDING') continue;
        for (const hop of esc.hops) {
          if (hop.crewId === crew.id) {
            hop.ambientRespondAfterMs = null;
          }
        }
      }
      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: `Controlezi acum grupul ${crew.name} (${crew.joinCode}).`,
        snapshot: state,
        crew,
      };
    }

    case 'HEARTBEAT_CREW': {
      const crew = state.crews[command.crewId];
      if (!crew) {
        return failResult(state, 404, 'Grup inexistent.', tickMutated);
      }
      crew.lastHeartbeatMs = nowMs;
      if (tickMutated) state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: tickMutated,
        messageRo: 'OK',
        snapshot: state,
        crew,
      };
    }

    case 'BOOK_SESSION': {
      const crew = state.crews[command.crewId];
      if (!crew) {
        return failResult(state, 404, 'Profilul grupului nu a fost găsit.', tickMutated);
      }
      const session = state.sessions[command.sessionId];
      if (!session) {
        return failResult(state, 404, 'Sesiunea selectată nu există.', tickMutated);
      }

      // Check duplicate booking by same crew on same session
      const alreadyOnSession = Object.values(state.bookings).find(
        (b) =>
          b.crewId === crew.id &&
          b.sessionId === session.id &&
          (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN'),
      );
      if (alreadyOnSession) {
        return {
          ok: true,
          status: 200,
          mutated: tickMutated,
          messageRo: `Aveți deja rezervare la ${session.venueName} (${session.startHHMM}).`,
          snapshot: state,
          booking: alreadyOnSession,
        };
      }

      const ev = verifySlotFeasibility({
        crew,
        session,
        venues: state.venues,
        bookings: state.bookings,
        sessions: state.sessions,
        swapEscrows: state.swapEscrows,
        effectiveClockMin: state.effectiveClockMin,
        effectiveLineup: state.effectiveLineup,
      });

      if (!ev.feasible) {
        return failResult(
          state,
          ev.eligibleForStandby ? 409 : 400,
          ev.reasonRo ?? 'Sesiunea nu poate fi rezervată pentru programul vostru.',
          tickMutated,
        );
      }

      const venue = state.venues.find((v) => v.id === session.venueId);
      const passCode = mintUniqueBookingPassCode(
        venue?.passPrefix ?? 'PAS',
        state.issuedPassCodes,
      );
      const bookingId = generateCoreId('bk');

      const created: BookingPass = {
        id: bookingId,
        passCode,
        sessionId: session.id,
        venueId: session.venueId,
        venueName: session.venueName,
        crewId: crew.id,
        partySize: crew.groupSize,
        status: 'CONFIRMED',
        source: 'DIRECT_BOOKING',
        createdAtMin: state.effectiveClockMin,
        createdAtMs: nowMs,
        escrowLockId: null,
        scheduleWarningRo: null,
        replacedByPassCode: null,
      };

      state.bookings[bookingId] = created;
      crew.controlMode = 'HUMAN_CLAIMED';

      // Cancel any WAITING standby of this crew in the same equivalenceGroup
      for (const req of Object.values(state.standbyRequests)) {
        if (
          req.crewId === crew.id &&
          req.equivalenceGroup === session.equivalenceGroup &&
          req.status === 'WAITING'
        ) {
          req.status = 'CANCELLED';
        }
      }

      state.kpiSummary = computeFestivalKpiSummary({
        sessions: state.sessions,
        bookings: state.bookings,
        checkIns: state.checkIns,
        duplicateScansBlockedCount: state.duplicateScansBlockedCount,
      });

      state.version += 1;
      return {
        ok: true,
        status: 201,
        mutated: true,
        messageRo: `Rezervat! ${session.venueName} · ${session.startHHMM}–${session.endHHMM} (${crew.groupSize} pers.).`,
        snapshot: state,
        booking: created,
      };
    }

    case 'CANCEL_BOOKING': {
      const booking = state.bookings[command.bookingId];
      if (!booking) {
        return failResult(state, 404, 'Rezervarea nu a fost găsită.', tickMutated);
      }
      if (!command.asStaff && command.actorCrewId && booking.crewId !== command.actorCrewId) {
        return failResult(
          state,
          403,
          'Nu poți anula rezervarea altui grup.',
          tickMutated,
        );
      }
      if (booking.status !== 'CONFIRMED') {
        return failResult(
          state,
          400,
          'Această rezervare nu mai este activă.',
          tickMutated,
        );
      }

      if (booking.escrowLockId) {
        const lockedEscrow = state.swapEscrows[booking.escrowLockId];
        if (lockedEscrow && lockedEscrow.status === 'PENDING') {
          withdrawPendingEscrow(
            state,
            lockedEscrow,
            'INVALIDATED_BY_SCHEDULE',
            'Rezervarea implicată în schimb a fost eliberată.',
          );
        }
      }

      booking.status = 'CANCELLED';
      booking.escrowLockId = null;

      runRedistributionSolver(state, {
        trigger: 'BOOKING_CANCELLED',
        nowMs,
        focusSessionId: booking.sessionId,
      });

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: `Rezervarea ${booking.passCode} a fost eliberată.`,
        snapshot: state,
        booking,
      };
    }

    case 'CREATE_STANDBY': {
      const crew = state.crews[command.crewId];
      if (!crew) {
        return failResult(state, 404, 'Profilul grupului nu a fost găsit.', tickMutated);
      }

      const acceptableIds = Array.isArray(command.acceptableVenueIds)
        ? command.acceptableVenueIds
        : [];
      const earliestStartMin = command.earliestStartMin ?? state.effectiveClockMin;
      const latestEndMin = command.latestEndMin ?? FESTIVAL_END_MIN;

      const candidateSessions = Object.values(state.sessions)
        .filter((s) => {
          if (s.equivalenceGroup !== command.equivalenceGroup) return false;
          if (acceptableIds.length > 0 && !acceptableIds.includes(s.venueId)) {
            return false;
          }
          if (s.status !== 'OPEN' || state.effectiveClockMin > s.checkInCutoffMin) {
            return false;
          }
          return s.startMin >= earliestStartMin && s.endMin <= latestEndMin;
        })
        .sort((a, b) => a.startMin - b.startMin);

      if (candidateSessions.length === 0) {
        return failResult(
          state,
          400,
          'Nu mai sunt sesiuni deschise în această fereastră orară.',
          tickMutated,
        );
      }

      const maxSlotCap = Math.max(...candidateSessions.map((s) => s.capacity));
      if (crew.groupSize > maxSlotCap) {
        return failResult(
          state,
          400,
          `Capacitate depășită: grupul are ${crew.groupSize} persoane, iar capacitatea maximă pe sesiune este ${maxSlotCap} persoane (nu despărțim grupul).`,
          tickMutated,
        );
      }

      // Check temporal feasibility across matching sessions
      const temporallyCompatible = candidateSessions.filter((s) => {
        const ev = verifySlotFeasibility({
          crew,
          session: s,
          venues: state.venues,
          bookings: state.bookings,
          sessions: state.sessions,
          swapEscrows: state.swapEscrows,
          effectiveClockMin: state.effectiveClockMin,
          effectiveLineup: state.effectiveLineup,
          computeRelaxations: false,
        });
        return ev.temporallyAndGroupCapFeasible;
      });

      if (temporallyCompatible.length === 0) {
        const sampleEval = verifySlotFeasibility({
          crew,
          session: candidateSessions[0],
          venues: state.venues,
          bookings: state.bookings,
          sessions: state.sessions,
          swapEscrows: state.swapEscrows,
          effectiveClockMin: state.effectiveClockMin,
          effectiveLineup: state.effectiveLineup,
          computeRelaxations: true,
        });
        return failResult(
          state,
          400,
          sampleEval.reasonRo ??
            'Nicio sesiune nu se încadrează între concertele voastre cu rezerva actuală.',
          tickMutated,
        );
      }

      // Reuse existing WAITING/OFFER_PENDING request for same crew & equivalenceGroup if present
      const existingReq = Object.values(state.standbyRequests).find(
        (r) =>
          r.crewId === crew.id &&
          r.equivalenceGroup === command.equivalenceGroup &&
          (r.status === 'WAITING' || r.status === 'OFFER_PENDING'),
      );

      if (existingReq) {
        existingReq.partySize = crew.groupSize;
        existingReq.acceptableVenueIds = acceptableIds;
        existingReq.earliestStartMin = earliestStartMin;
        existingReq.latestEndMin = latestEndMin;
        runRedistributionSolver(state, {
          trigger: 'STANDBY_UPDATED',
          nowMs,
          focusEquivalenceGroup: command.equivalenceGroup,
        });
        state.version += 1;
        return {
          ok: true,
          status: 200,
          mutated: true,
          messageRo:
            existingReq.status === 'OFFER_PENDING'
              ? 'Am găsit deja un loc disponibil — confirmă din notificare!'
              : 'Ești pe lista de așteptare. Te anunțăm imediat ce se eliberează un loc potrivit!',
          snapshot: state,
          standbyRequest: existingReq,
        };
      }

      const reqId = generateCoreId('stb');
      const createdReq: StandbyRequest = {
        id: reqId,
        crewId: crew.id,
        partySize: crew.groupSize,
        equivalenceGroup: command.equivalenceGroup,
        acceptableVenueIds: acceptableIds,
        earliestStartMin,
        latestEndMin,
        status: 'WAITING',
        createdAtMs: nowMs,
        lastDiagnosticReason:
          'Monitorizăm ambele locații echivalente pentru o eliberare sau rocadă.',
      };

      state.standbyRequests[reqId] = createdReq;
      crew.controlMode = 'HUMAN_CLAIMED';

      runRedistributionSolver(state, {
        trigger: 'STANDBY_CREATED',
        nowMs,
        focusEquivalenceGroup: command.equivalenceGroup,
      });

      state.version += 1;
      return {
        ok: true,
        status: 201,
        mutated: true,
        messageRo:
          createdReq.status === 'OFFER_PENDING'
            ? 'Am găsit imediat un loc disponibil pentru voi — confirmă din notificare!'
            : 'Te-am trecut pe așteptare. Cum se eliberează un loc potrivit, primești o notificare scurtă!',
        snapshot: state,
        standbyRequest: createdReq,
      };
    }

    case 'CANCEL_STANDBY': {
      const req = state.standbyRequests[command.standbyRequestId];
      if (!req) {
        return failResult(state, 404, 'Cererea de așteptare nu există.', tickMutated);
      }
      if (command.actorCrewId && req.crewId !== command.actorCrewId) {
        return failResult(state, 403, 'Acces nepermis.', tickMutated);
      }

      // Withdraw any pending escrow involving this standby request
      for (const esc of Object.values(state.swapEscrows)) {
        if (
          esc.status === 'PENDING' &&
          esc.standbyRequestIds.includes(req.id)
        ) {
          withdrawPendingEscrow(
            state,
            esc,
            'DECLINED',
            'Cererea de așteptare a fost oprită.',
          );
        }
      }

      req.status = 'CANCELLED';
      runRedistributionSolver(state, {
        trigger: 'STANDBY_CANCELLED',
        nowMs,
      });

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: 'Ai ieșit de pe lista de așteptare.',
        snapshot: state,
        standbyRequest: req,
      };
    }

    case 'RESPOND_ESCROW': {
      const escrow = state.swapEscrows[command.escrowId];
      if (!escrow || escrow.status !== 'PENDING') {
        return failResult(
          state,
          400,
          'Această propunere nu mai este activă.',
          tickMutated,
        );
      }

      const hop = escrow.hops.find((h) => h.crewId === command.crewId);
      if (!hop) {
        return failResult(
          state,
          403,
          'Grupul tău nu face parte din această propunere.',
          tickMutated,
        );
      }

      const crew = state.crews[command.crewId];
      if (crew) {
        crew.controlMode = 'HUMAN_CLAIMED';
        hop.ambientRespondAfterMs = null;
      }

      if (command.decision === 'DECLINE') {
        hop.consent = 'DECLINED';
        hop.respondedAtMs = nowMs;
        if (!state.declinedChainSignatures.includes(escrow.chainSignature)) {
          state.declinedChainSignatures.push(escrow.chainSignature);
        }
        withdrawPendingEscrow(
          state,
          escrow,
          'DECLINED',
          `Propunere refuzată de ${hop.crewName}. Rezervările existente au rămas neschimbate.`,
        );

        runRedistributionSolver(state, {
          trigger: 'ESCROW_DECLINED',
          nowMs,
        });

        state.version += 1;
        return {
          ok: true,
          status: 200,
          mutated: true,
          messageRo: 'Ai refuzat propunerea. Programul tău actual rămâne neschimbat.',
          snapshot: state,
          escrow,
        };
      }

      // ACCEPT
      hop.consent = 'ACCEPTED';
      hop.respondedAtMs = nowMs;

      if (escrow.hops.every((h) => h.consent === 'ACCEPTED')) {
        const commitRes = commitSwapEscrow(state, escrow.id, nowMs);
        if (!commitRes.committed) {
          runRedistributionSolver(state, {
            trigger: 'COMMIT_REVERIFY_FAILED',
            nowMs,
          });
          return failResult(state, 409, commitRes.reasonRo, true);
        }
        state.version += 1;
        return {
          ok: true,
          status: 200,
          mutated: true,
          messageRo: `Locul la ${hop.toVenueName} (${hop.toSessionStartHHMM}–${hop.toSessionEndHHMM}) este confirmat!`,
          snapshot: state,
          escrow,
        };
      }

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: 'Ai confirmat! Așteptăm confirmarea celuilalt grup (biletul tău rămâne sigur până atunci).',
        snapshot: state,
        escrow,
      };
    }

    case 'SET_CHAINED_FLOW_STOPS': {
      const crew = state.crews[command.crewId];
      if (!crew) {
        return failResult(state, 404, 'Grup inexistent.', tickMutated);
      }
      const validFlowSet = new Set(
        state.venues
          .filter((v) => v.serviceMode === 'PARALLEL_STATIONS')
          .map((v) => v.id),
      );
      crew.chainedFlowVenueIds = [
        ...new Set(command.chainedFlowVenueIds.filter((id) => validFlowSet.has(id))),
      ].slice(0, 3);
      reconcileActiveBookingsAndEscrows(state, nowMs);
      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: 'Opririle pe traseu au fost actualizate.',
        snapshot: state,
        crew,
      };
    }

    case 'CREATE_FLOW_PASS': {
      const crew = state.crews[command.crewId];
      if (!crew) {
        return failResult(state, 404, 'Grup inexistent.', tickMutated);
      }
      const uniqueIds = [...new Set(command.stopVenueIds)].slice(0, 4);
      if (uniqueIds.length === 0) {
        return failResult(state, 400, 'Alege cel puțin o oprire pe traseu.', tickMutated);
      }

      const venueById = new Map(state.venues.map((v) => [v.id, v]));
      const stops: FlowQueuePass['stops'] = [];

      for (const vid of uniqueIds) {
        const v = venueById.get(vid);
        if (!v || !v.isLive || v.serviceMode !== 'PARALLEL_STATIONS') {
          return failResult(
            state,
            400,
            'Una dintre locațiile alese nu este disponibilă pentru coadă continuă.',
            tickMutated,
          );
        }
        stops.push({
          venueId: v.id,
          venueName: v.name,
          status: 'EN_ROUTE',
          verifiedArrivedCount: null,
          checkedInAtMs: null,
        });
      }

      // Cancel any previous ACTIVE flow pass for this crew first so virtualQueue never duplicates
      for (const oldFp of Object.values(state.flowPasses)) {
        if (oldFp.crewId === crew.id && oldFp.status === 'ACTIVE') {
          for (const st of oldFp.stops) {
            if (st.status === 'EN_ROUTE') {
              const v = venueById.get(st.venueId);
              if (v) {
                v.virtualQueue = Math.max(0, v.virtualQueue - oldFp.partySize);
                v.updatedAtMs = nowMs;
              }
            }
          }
          oldFp.status = 'CANCELLED';
          oldFp.updatedAtMs = nowMs;
        }
      }

      for (const st of stops) {
        const v = venueById.get(st.venueId)!;
        v.virtualQueue += crew.groupSize;
        v.updatedAtMs = nowMs;
      }

      const passCode = mintUniqueBookingPassCode('QUE', state.issuedPassCodes);
      const id = generateCoreId('fp');
      const created: FlowQueuePass = {
        id,
        passCode,
        crewId: crew.id,
        partySize: crew.groupSize,
        originAnchorId: command.originAnchorId ?? crew.originAnchorId,
        nextStage: command.nextStage ?? null,
        targetArrivalMin: command.targetArrivalMin ?? null,
        usableBudgetMinutes: command.usableBudgetMinutes ?? null,
        stops,
        status: 'ACTIVE',
        replacedByPassCode: null,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };

      state.flowPasses[id] = created;
      crew.chainedFlowVenueIds = stops
        .filter((s) => s.status === 'EN_ROUTE')
        .map((s) => s.venueId)
        .slice(0, 3);
      reconcileActiveBookingsAndEscrows(state, nowMs);
      state.version += 1;
      return {
        ok: true,
        status: 201,
        mutated: true,
        messageRo: `Traseu salvat! Ai intrat în coada virtuală (${stops.map((s) => s.venueName).join(' → ')}).`,
        snapshot: state,
        flowPass: created,
      };
    }

    case 'CANCEL_FLOW_PASS': {
      const fp = state.flowPasses[command.flowPassId];
      if (!fp || fp.status !== 'ACTIVE') {
        return failResult(state, 404, 'Traseul nu mai este activ.', tickMutated);
      }
      if (command.actorCrewId && fp.crewId !== command.actorCrewId) {
        return failResult(state, 403, 'Acces nepermis.', tickMutated);
      }
      const venueById = new Map(state.venues.map((v) => [v.id, v]));
      for (const st of fp.stops) {
        if (st.status === 'EN_ROUTE') {
          const v = venueById.get(st.venueId);
          if (v) {
            v.virtualQueue = Math.max(0, v.virtualQueue - fp.partySize);
            v.updatedAtMs = nowMs;
          }
        }
      }
      fp.status = 'CANCELLED';
      fp.updatedAtMs = nowMs;
      const crew = state.crews[fp.crewId];
      if (crew) {
        const remainingStops = Object.values(state.flowPasses)
          .filter((other) => other.crewId === crew.id && other.status === 'ACTIVE')
          .flatMap((other) =>
            other.stops
              .filter((s) => s.status === 'EN_ROUTE')
              .map((s) => s.venueId),
          );
        crew.chainedFlowVenueIds = [...new Set(remainingStops)].slice(0, 3);
      }
      reconcileActiveBookingsAndEscrows(state, nowMs);
      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: 'Traseul de coadă a fost anulat.',
        snapshot: state,
        flowPass: fp,
      };
    }

    case 'REROUTE_FLOW_PASS': {
      const fp = state.flowPasses[command.flowPassId];
      if (!fp || fp.status !== 'ACTIVE') {
        return failResult(state, 404, 'Traseul nu mai este activ.', tickMutated);
      }
      if (command.actorCrewId && fp.crewId !== command.actorCrewId) {
        return failResult(state, 403, 'Acces nepermis.', tickMutated);
      }
      const venueById = new Map(state.venues.map((v) => [v.id, v]));
      const newVenue = venueById.get(command.newVenueId);
      if (!newVenue || !newVenue.isLive || newVenue.serviceMode !== 'PARALLEL_STATIONS') {
        return failResult(state, 400, 'Locația alternativă nu este activă.', tickMutated);
      }
      const stopIdx = fp.stops.findIndex(
        (s) => s.venueId === command.oldVenueId && s.status === 'EN_ROUTE',
      );
      if (stopIdx === -1) {
        return failResult(state, 400, 'Oprirea nu mai poate fi schimbată.', tickMutated);
      }

      const oldVenue = venueById.get(command.oldVenueId);
      if (oldVenue) {
        oldVenue.virtualQueue = Math.max(0, oldVenue.virtualQueue - fp.partySize);
        oldVenue.updatedAtMs = nowMs;
      }
      newVenue.virtualQueue += fp.partySize;
      newVenue.updatedAtMs = nowMs;

      const freshCode = mintUniqueBookingPassCode('QUE', state.issuedPassCodes);
      fp.status = 'REROUTED';
      fp.replacedByPassCode = freshCode;
      fp.updatedAtMs = nowMs;

      const newStops = fp.stops.map((s, idx) =>
        idx === stopIdx
          ? {
              venueId: newVenue.id,
              venueName: newVenue.name,
              status: 'EN_ROUTE' as const,
              verifiedArrivedCount: null,
              checkedInAtMs: null,
            }
          : { ...s },
      );

      const newId = generateCoreId('fp');
      const reroutedFp: FlowQueuePass = {
        ...fp,
        id: newId,
        passCode: freshCode,
        stops: newStops,
        status: 'ACTIVE',
        replacedByPassCode: null,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };

      state.flowPasses[newId] = reroutedFp;
      const crew = state.crews[fp.crewId];
      if (crew) {
        crew.chainedFlowVenueIds = newStops
          .filter((s) => s.status === 'EN_ROUTE')
          .map((s) => s.venueId)
          .slice(0, 3);
      }
      reconcileActiveBookingsAndEscrows(state, nowMs);

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: `Schimbat pe ${newVenue.name}!`,
        snapshot: state,
        flowPass: reroutedFp,
      };
    }

    case 'PATCH_VENUE': {
      const idx = state.venues.findIndex((v) => v.id === command.venueId);
      if (idx === -1) {
        return failResult(state, 404, 'Locația nu a fost găsită.', tickMutated);
      }
      const prevVenue = state.venues[idx];
      const updated = applyVenuePatch(prevVenue, command.patch, nowMs);
      if (prevVenue.equivalenceGroup) {
        updated.equivalenceGroup = prevVenue.equivalenceGroup;
      }
      state.venues[idx] = updated;

      // If a BATCH_SESSION venue was turned live from Cold Start without sessions, generate its timetable
      if (
        updated.isLive &&
        updated.equivalenceGroup &&
        !Object.values(state.sessions).some((s) => s.venueId === updated.id)
      ) {
        const generated = generateTimetableSessions([updated], state.effectiveClockMin);
        Object.assign(state.sessions, generated);
      }

      // Propagate batchCapacity updates to upcoming OPEN sessions
      if (
        command.patch.batchCapacity !== undefined &&
        updated.equivalenceGroup
      ) {
        for (const sess of Object.values(state.sessions)) {
          if (sess.venueId === updated.id && sess.status === 'OPEN') {
            sess.capacity = updated.batchCapacity;
          }
        }
      }

      runRedistributionSolver(state, {
        trigger: 'VENUE_PATCHED',
        nowMs,
      });

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: `${updated.name} a fost actualizat.`,
        snapshot: state,
      };
    }

    case 'ADD_WALK_INS': {
      const sess = state.sessions[command.sessionId];
      if (!sess) {
        return failResult(state, 404, 'Sesiunea nu există.', tickMutated);
      }
      const partySize = clampInt(command.partySize, 1, sess.capacity);

      // Compute raw seats not held by CONFIRMED/CHECKED_IN bookings
      let confirmedSeats = 0;
      for (const bk of Object.values(state.bookings)) {
        if (
          bk.sessionId === sess.id &&
          (bk.status === 'CONFIRMED' || bk.status === 'CHECKED_IN')
        ) {
          confirmedSeats += bk.partySize;
        }
      }

      const rawFree = Math.max(
        0,
        sess.capacity - sess.walkInSpotsTaken - confirmedSeats,
      );
      if (partySize > rawFree) {
        return failResult(
          state,
          409,
          `Mai sunt doar ${rawFree} locuri disponibile fizic pe această sesiune.`,
          tickMutated,
        );
      }

      sess.walkInSpotsTaken += partySize;

      // Walk-in intake reconciles any uncommitted pending escrow targeting this session
      // and records zero claimed swap recoveries when walk-ins fill the open seats!
      runRedistributionSolver(state, {
        trigger: 'WALK_IN_INTAKE',
        nowMs,
        focusSessionId: sess.id,
        walkInSeatsJustAdded: partySize,
      });

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: `+${partySize} pers. Walk-In înregistrate la ${sess.venueName} (${sess.startHHMM}). 0 vizite atribuite redistribuirii dinamice.`,
        snapshot: state,
      };
    }

    case 'VERIFY_CHECK_IN': {
      const codeQuery = normalizeCode(command.passCode);
      if (!codeQuery) {
        return failResult(state, 400, 'Introdu un cod de bilet valid.', tickMutated);
      }

      // 1. Search session bookings
      const matchingBookings = Object.values(state.bookings).filter((b) =>
        codeMatches(b.passCode, codeQuery),
      );
      const activeOrCheckedBooking =
        matchingBookings.find(
          (b) => b.status === 'CONFIRMED' || b.status === 'CHECKED_IN',
        ) ?? matchingBookings[0];

      if (activeOrCheckedBooking) {
        const bk = activeOrCheckedBooking;
        if (command.venueId && bk.venueId !== command.venueId) {
          return failResult(
            state,
            400,
            `Codul ${bk.passCode} este emis pentru ${bk.venueName}, nu pentru această locație.`,
            tickMutated,
          );
        }

        const venue = state.venues.find((v) => v.id === bk.venueId);

        if (
          bk.status === 'CHECKED_IN' ||
          Object.values(state.checkIns).some((c) => c.bookingId === bk.id)
        ) {
          state.duplicateScansBlockedCount += 1;
          if (venue) {
            venue.kpis.duplicateScansBlocked += 1;
            venue.updatedAtMs = nowMs;
          }
          state.kpiSummary = computeFestivalKpiSummary({
            sessions: state.sessions,
            bookings: state.bookings,
            checkIns: state.checkIns,
            duplicateScansBlockedCount: state.duplicateScansBlockedCount,
          });
          return failResult(
            state,
            409,
            `Scanare duplicată blocată! Codul ${bk.passCode} a fost deja verificat anterior.`,
            true,
          );
        }

        if (bk.status === 'SUPERSEDED_BY_SWAP') {
          return failResult(
            state,
            400,
            `Codul vechi ${bk.passCode} a fost înlocuit prin schimb cu ${bk.replacedByPassCode ?? 'un cod nou'}.`,
            tickMutated,
          );
        }

        if (bk.status === 'CANCELLED') {
          return failResult(
            state,
            400,
            `Codul ${bk.passCode} a fost anulat.`,
            tickMutated,
          );
        }

        if (
          !Number.isFinite(command.verifiedArrivedCount) ||
          command.verifiedArrivedCount < 1 ||
          command.verifiedArrivedCount > bk.partySize
        ) {
          return failResult(
            state,
            400,
            `Numărul persoanelor sosite trebuie să fie între 1 și ${bk.partySize} (cât a fost rezervat).`,
            tickMutated,
          );
        }

        const arrivedCount = Math.round(command.verifiedArrivedCount);
        bk.status = 'CHECKED_IN';
        bk.escrowLockId = null;

        const checkInId = generateCoreId('chk');
        const checkIn: VerifiedCheckIn = {
          id: checkInId,
          targetKind: 'SESSION_BOOKING',
          bookingId: bk.id,
          flowPassId: null,
          passCode: bk.passCode,
          sessionId: bk.sessionId,
          venueId: bk.venueId,
          venueName: bk.venueName,
          crewId: bk.crewId,
          bookedPartySize: bk.partySize,
          verifiedArrivedCount: arrivedCount,
          checkedInAtMin: state.effectiveClockMin,
          checkedInAtMs: nowMs,
          source: bk.source,
        };

        state.checkIns[checkInId] = checkIn;
        if (venue) {
          venue.kpis.verifiedAttendance += arrivedCount;
          venue.updatedAtMs = nowMs;
        }

        state.kpiSummary = computeFestivalKpiSummary({
          sessions: state.sessions,
          bookings: state.bookings,
          checkIns: state.checkIns,
          duplicateScansBlockedCount: state.duplicateScansBlockedCount,
        });

        state.version += 1;
        return {
          ok: true,
          status: 200,
          mutated: true,
          messageRo: `Check-in verificat pentru ${bk.passCode}: ${arrivedCount} prezenți fizic (din ${bk.partySize} locuri rezervate).`,
          snapshot: state,
          checkIn,
          booking: bk,
        };
      }

      // 2. Search continuous flow queue passes
      const matchingFlows = Object.values(state.flowPasses).filter((fp) =>
        codeMatches(fp.passCode, codeQuery),
      );
      const flowPass =
        matchingFlows.find((f) => f.status === 'ACTIVE' || f.status === 'COMPLETED') ??
        matchingFlows[0];

      if (flowPass) {
        if (flowPass.status === 'REROUTED') {
          return failResult(
            state,
            400,
            `Codul vechi ${flowPass.passCode} a fost înlocuit prin rerutare cu ${flowPass.replacedByPassCode ?? 'un cod nou'}.`,
            tickMutated,
          );
        }
        if (flowPass.status === 'CANCELLED') {
          return failResult(
            state,
            400,
            `Codul ${flowPass.passCode} a fost anulat.`,
            tickMutated,
          );
        }

        const targetStop = command.venueId
          ? flowPass.stops.find((s) => s.venueId === command.venueId)
          : flowPass.stops.find((s) => s.status === 'EN_ROUTE') ??
            flowPass.stops[0];

        if (!targetStop) {
          return failResult(
            state,
            400,
            `Traseul ${flowPass.passCode} nu include această locație.`,
            tickMutated,
          );
        }

        const venue = state.venues.find((v) => v.id === targetStop.venueId);

        if (targetStop.status === 'CHECKED_IN') {
          state.duplicateScansBlockedCount += 1;
          if (venue) {
            venue.kpis.duplicateScansBlocked += 1;
            venue.updatedAtMs = nowMs;
          }
          state.kpiSummary = computeFestivalKpiSummary({
            sessions: state.sessions,
            bookings: state.bookings,
            checkIns: state.checkIns,
            duplicateScansBlockedCount: state.duplicateScansBlockedCount,
          });
          return failResult(
            state,
            409,
            `Scanare duplicată blocată! Codul ${flowPass.passCode} a fost deja scanat la ${targetStop.venueName}.`,
            true,
          );
        }

        if (
          !Number.isFinite(command.verifiedArrivedCount) ||
          command.verifiedArrivedCount < 1 ||
          command.verifiedArrivedCount > flowPass.partySize
        ) {
          return failResult(
            state,
            400,
            `Numărul persoanelor sosite trebuie să fie între 1 și ${flowPass.partySize}.`,
            tickMutated,
          );
        }

        const arrivedCount = Math.round(command.verifiedArrivedCount);
        targetStop.status = 'CHECKED_IN';
        targetStop.verifiedArrivedCount = arrivedCount;
        targetStop.checkedInAtMs = nowMs;

        if (venue) {
          venue.virtualQueue = Math.max(0, venue.virtualQueue - flowPass.partySize);
          venue.kpis.verifiedAttendance += arrivedCount;
          venue.updatedAtMs = nowMs;
        }

        if (flowPass.stops.every((s) => s.status === 'CHECKED_IN')) {
          flowPass.status = 'COMPLETED';
        }
        flowPass.updatedAtMs = nowMs;
        const fpCrew = state.crews[flowPass.crewId];
        if (fpCrew) {
          const remainingEnRoute = Object.values(state.flowPasses)
            .filter((other) => other.crewId === fpCrew.id && other.status === 'ACTIVE')
            .flatMap((other) =>
              other.stops
                .filter((s) => s.status === 'EN_ROUTE')
                .map((s) => s.venueId),
            );
          fpCrew.chainedFlowVenueIds = [...new Set(remainingEnRoute)].slice(0, 3);
        }

        const checkInId = generateCoreId('chk');
        const checkIn: VerifiedCheckIn = {
          id: checkInId,
          targetKind: 'FLOW_QUEUE',
          bookingId: null,
          flowPassId: flowPass.id,
          passCode: flowPass.passCode,
          sessionId: null,
          venueId: targetStop.venueId,
          venueName: targetStop.venueName,
          crewId: flowPass.crewId,
          bookedPartySize: flowPass.partySize,
          verifiedArrivedCount: arrivedCount,
          checkedInAtMin: state.effectiveClockMin,
          checkedInAtMs: nowMs,
          source: 'FLOW_QUEUE',
        };
        state.checkIns[checkInId] = checkIn;

        state.kpiSummary = computeFestivalKpiSummary({
          sessions: state.sessions,
          bookings: state.bookings,
          checkIns: state.checkIns,
          duplicateScansBlockedCount: state.duplicateScansBlockedCount,
        });

        state.version += 1;
        return {
          ok: true,
          status: 200,
          mutated: true,
          messageRo: `Check-in coadă verificat (${flowPass.passCode}): ${arrivedCount} prezenți din ${flowPass.partySize} rezervați.`,
          snapshot: state,
          checkIn,
          flowPass,
        };
      }

      return failResult(
        state,
        404,
        `Codul ${codeQuery} nu există în registrul de rezervări.`,
        tickMutated,
      );
    }

    case 'SET_CLOCK': {
      const currentMin = computeEffectiveFestivalMinutes(state.clock, nowMs);
      let nextMin = currentMin;

      if (typeof command.setFestivalMinutes === 'number') {
        nextMin = clampInt(
          command.setFestivalMinutes,
          FESTIVAL_START_MIN,
          FESTIVAL_END_MIN,
        );
      } else if (typeof command.deltaMinutes === 'number') {
        nextMin = clampInt(
          currentMin + command.deltaMinutes,
          FESTIVAL_START_MIN,
          FESTIVAL_END_MIN,
        );
      }

      const nextMode =
        command.mode ??
        (typeof command.setFestivalMinutes === 'number' ||
        typeof command.deltaMinutes === 'number'
          ? 'FESTIVAL_ANCHOR'
          : state.clock.mode);

      state.clock = {
        mode: nextMode,
        anchorFestivalMinutes: nextMin,
        anchorWallMs: nowMs,
      };

      refreshClockLineupAndSessions(state, nowMs);
      reconcileActiveFlowPassesInPlace(state, nowMs);
      runRedistributionSolver(state, {
        trigger: 'CLOCK_UPDATED',
        nowMs,
      });

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: `Ceasul festivalului a fost setat la ${state.effectiveClockHHMM} (${state.clock.mode === 'WALL_CLOCK' ? 'Ora Reală București' : 'Ancoră Demo'}).`,
        snapshot: state,
      };
    }

    case 'SET_STAGE_OVERRIDE': {
      if (command.kind === 'CLEAR_ALL') {
        state.stageOverrides = {};
      } else if (command.kind === 'CLEAR_ONE' && command.key) {
        delete state.stageOverrides[command.key];
      } else if (command.kind === 'STAGE_DELAY' && command.stage) {
        const key = `stage:${command.stage}`;
        const delay = clampInt(command.delayMinutes ?? 0, -60, 120);
        if (delay === 0) {
          delete state.stageOverrides[key];
        } else {
          state.stageOverrides[key] = {
            key,
            kind: 'STAGE_DELAY',
            stage: command.stage,
            delayMinutes: delay,
            noteRo:
              command.noteRo ??
              `${command.stage} ${delay > 0 ? `+${delay}` : delay} min`,
            updatedAtMs: nowMs,
          };
        }
      } else if (command.kind === 'SET_TIME' && command.setId) {
        const key = `set:${command.setId}`;
        if (
          command.startMinutes === undefined &&
          command.delayMinutes === undefined
        ) {
          delete state.stageOverrides[key];
        } else {
          state.stageOverrides[key] = {
            key,
            kind: 'SET_TIME',
            setId: command.setId,
            startMinutes: command.startMinutes,
            endMinutes: command.endMinutes,
            delayMinutes: command.delayMinutes,
            noteRo:
              command.noteRo ??
              (command.startMinutes !== undefined
                ? `Mutat la ${formatFestivalMinutes(command.startMinutes)}`
                : undefined),
            updatedAtMs: nowMs,
          };
        }
      } else {
        return failResult(state, 400, 'Parametri invalizi pentru modificarea programului.', tickMutated);
      }

      refreshClockLineupAndSessions(state, nowMs);
      reconcileActiveFlowPassesInPlace(state, nowMs);
      runRedistributionSolver(state, {
        trigger: 'STAGE_SCHEDULE_SHIFT',
        nowMs,
      });

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo:
          'Modificarea de program a fost aplicată — toate rezervările și ofertele active au fost re-verificate instant.',
        snapshot: state,
      };
    }

    case 'SET_AMBIENT_AUTO_RESPONSE': {
      state.opsConfig.ambientAutoResponse = Boolean(command.enabled);

      for (const esc of Object.values(state.swapEscrows)) {
        if (esc.status !== 'PENDING') continue;
        for (const hop of esc.hops) {
          if (hop.consent !== 'PENDING') continue;
          const crew = state.crews[hop.crewId];
          if (crew?.controlMode === 'AMBIENT_SIMULATED') {
            hop.ambientRespondAfterMs = state.opsConfig.ambientAutoResponse
              ? nowMs + AMBIENT_AUTO_RESPONSE_DELAY_MS
              : null;
          }
        }
      }

      state.version += 1;
      return {
        ok: true,
        status: 200,
        mutated: true,
        messageRo: state.opsConfig.ambientAutoResponse
          ? 'Răspunsul automat al grupurilor ambientale este PORNIT.'
          : 'Răspunsul automat al grupurilor ambientale este OPRIT (mod control manual).',
        snapshot: state,
      };
    }
  }
}
