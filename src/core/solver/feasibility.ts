import type { FestivalStage } from '../../data/mockLineup.js';
import {
  formatFestivalMinutes,
  getWalkMinutesBetweenCoords,
  getZoneAnchor,
  STAGE_ANCHORS,
  type FestivalZoneId,
  type LiveVenue,
  type MapCoordinate,
} from '../../data/mockVenues.js';
import type {
  BookingPass,
  CrewProfile,
  EffectiveArtistSet,
  PrunedFailureCode,
  SessionSlot,
  SwapEscrow,
} from '../domain/types.js';

export interface FlowStopEvaluation {
  venueId: string;
  venueName: string;
  placement: 'PRE_SESSION' | 'POST_SESSION';
  walkMinutes: number;
  queueWaitMinutes: number;
  serviceMinutes: number;
  dwellMinutes: number;
  totalStayMinutes: number;
  arriveMin: number;
  departMin: number;
}

export type CounterfactualRelaxation =
  | {
      kind: 'REDUCE_BUFFER';
      currentBufferMin: number;
      suggestedBufferMin: number;
      gainedMinutes: number;
      descriptionRo: string;
    }
  | {
      kind: 'SUBSTITUTE_FLOW_STOP';
      removeVenueId: string;
      removeVenueName: string;
      replaceWithVenueId: string;
      replaceWithVenueName: string;
      savedMinutes: number;
      descriptionRo: string;
    }
  | {
      kind: 'DROP_FLOW_STOP';
      removeVenueId: string;
      removeVenueName: string;
      savedMinutes: number;
      descriptionRo: string;
    }
  | {
      kind: 'JOIN_EQUIVALENCE_STANDBY';
      equivalenceGroup: string;
      sessionId: string;
      descriptionRo: string;
    };

export interface SlotFeasibilityEvaluation {
  feasible: boolean;
  /** True if timing & max capacity fit, even if current seats are booked by others */
  temporallyAndGroupCapFeasible: boolean;
  eligibleForStandby: boolean;
  failureCode: PrunedFailureCode | null;
  deficitMinutes: number;
  reasonRo: string | null;
  originAnchorId: FestivalZoneId;
  originLabel: string;
  departOriginMin: number;
  walkMinutesToSession: number;
  arriveAtSessionMin: number;
  cutoffMarginMin: number;
  nextConcertSet: EffectiveArtistSet | null;
  nextStage: FestivalStage | null;
  targetStageArrivalMin: number | null;
  walkMinutesAfterSession: number;
  arriveAtNextStageMin: number | null;
  concertMarginMin: number | null;
  totalWalkMinutes: number;
  availableSeats: number;
  preFlowStops: FlowStopEvaluation[];
  postFlowStops: FlowStopEvaluation[];
  relaxations: CounterfactualRelaxation[];
}

export function computeFlowStopTiming(
  venue: Pick<
    LiveVenue,
    | 'activeStations'
    | 'groupOrderTogether'
    | 'physicalQueue'
    | 'virtualQueue'
    | 'serviceMinutes'
    | 'dwellMinutes'
  >,
  groupSize: number,
): {
  queueWaitMinutes: number;
  serviceMinutes: number;
  dwellMinutes: number;
  totalStayMinutes: number;
} {
  const G = Math.max(1, Math.round(groupSize));
  const S = Math.max(1, Math.round(venue.activeStations));
  const totalQ = Math.max(
    0,
    Math.round(venue.physicalQueue + venue.virtualQueue),
  );
  const serv = Math.max(1, Math.round(venue.serviceMinutes));
  const dwell = Math.max(0, Math.round(venue.dwellMinutes));

  const queueWaitMinutes = Math.floor(totalQ / S) * serv;
  const serviceMinutes = venue.groupOrderTogether
    ? serv
    : Math.max(serv, Math.ceil((totalQ + G) / S) * serv - queueWaitMinutes);

  return {
    queueWaitMinutes,
    serviceMinutes,
    dwellMinutes: dwell,
    totalStayMinutes: queueWaitMinutes + serviceMinutes + dwell,
  };
}

export function getRemainingSessionSeats(params: {
  session: SessionSlot;
  bookings: Record<string, BookingPass>;
  swapEscrows?: Record<string, SwapEscrow>;
  vacatingBookingIds?: ReadonlySet<string>;
  ignoreEscrowId?: string;
}): number {
  const {
    session,
    bookings,
    swapEscrows,
    vacatingBookingIds,
    ignoreEscrowId,
  } = params;

  if (session.status === 'CANCELLED' || session.status === 'COMPLETED') {
    return 0;
  }

  let bookedSeats = 0;
  for (const bk of Object.values(bookings)) {
    if (bk.sessionId !== session.id) continue;
    if (bk.status !== 'CONFIRMED' && bk.status !== 'CHECKED_IN') continue;
    if (vacatingBookingIds?.has(bk.id)) continue;
    bookedSeats += bk.partySize;
  }

  let escrowIncomingSeats = 0;
  if (swapEscrows) {
    for (const esc of Object.values(swapEscrows)) {
      if (esc.status !== 'PENDING') continue;
      if (ignoreEscrowId && esc.id === ignoreEscrowId) continue;
      for (const hop of esc.hops) {
        if (hop.toSessionId === session.id) {
          // Only count seats beyond any booking in this session simultaneously vacating in the SAME escrow
          escrowIncomingSeats += hop.partySize;
        }
        if (
          hop.fromSessionId === session.id &&
          hop.fromBookingId &&
          !vacatingBookingIds?.has(hop.fromBookingId)
        ) {
          escrowIncomingSeats -= hop.partySize;
        }
      }
    }
  }

  const netHeld = Math.max(0, escrowIncomingSeats);
  return Math.max(
    0,
    session.capacity - session.walkInSpotsTaken - bookedSeats - netHeld,
  );
}

export interface ResolvedCrewWindow {
  originAnchorId: FestivalZoneId;
  originCoords: MapCoordinate;
  originLabel: string;
  departMin: number;
  overlappingMustSeeSet: EffectiveArtistSet | null;
  boundOriginSet: EffectiveArtistSet | null;
  nextConcertSet: EffectiveArtistSet | null;
  targetStageArrivalMin: number | null;
}

export function resolveCrewScheduleWindow(params: {
  crew: CrewProfile;
  effectiveClockMin: number;
  effectiveLineup: readonly EffectiveArtistSet[];
  candidateSession: SessionSlot;
}): ResolvedCrewWindow {
  const { crew, effectiveClockMin, effectiveLineup, candidateSession } = params;
  const setById = new Map(effectiveLineup.map((s) => [s.id, s]));

  const boundOriginSet = crew.boundOriginSetId
    ? setById.get(crew.boundOriginSetId) ?? null
    : null;

  const mustSeeSets = crew.mustSeeSetIds
    .map((id) => setById.get(id))
    .filter((s): s is EffectiveArtistSet => Boolean(s))
    .sort(
      (a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes,
    );

  const explicitTarget =
    crew.targetNextSetId && crew.targetNextSetId !== boundOriginSet?.id
      ? setById.get(crew.targetNextSetId) ?? null
      : null;

  // Check if any must-see concert (other than boundOriginSet which acts as departure anchor)
  // directly overlaps the session [startMin, endMin)
  let overlappingMustSeeSet: EffectiveArtistSet | null = null;
  const protectedSetsForOverlap =
    explicitTarget && !mustSeeSets.some((s) => s.id === explicitTarget.id)
      ? [...mustSeeSets, explicitTarget].sort(
          (a, b) =>
            a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes,
        )
      : mustSeeSets;

  for (const set of protectedSetsForOverlap) {
    if (boundOriginSet && set.id === boundOriginSet.id) continue;
    if (
      set.startMinutes < candidateSession.endMin &&
      candidateSession.startMin < set.endMinutes
    ) {
      overlappingMustSeeSet = set;
      break;
    }
  }

  let originAnchorId: FestivalZoneId = crew.originAnchorId;
  let departMin = effectiveClockMin;

  // Find latest must-see concert finishing at or before session start
  let precedingSet: EffectiveArtistSet | null = null;
  for (const set of mustSeeSets) {
    if (set.endMinutes <= candidateSession.startMin) {
      precedingSet = set;
    }
  }

  const activePrecedingSet =
    precedingSet && precedingSet.endMinutes >= effectiveClockMin
      ? precedingSet
      : null;

  if (
    activePrecedingSet &&
    (!boundOriginSet ||
      activePrecedingSet.endMinutes > boundOriginSet.endMinutes)
  ) {
    originAnchorId = activePrecedingSet.stage;
    departMin = Math.max(effectiveClockMin, activePrecedingSet.endMinutes);
  } else if (boundOriginSet) {
    originAnchorId = boundOriginSet.stage;
    departMin = Math.max(effectiveClockMin, boundOriginSet.endMinutes);
  }

  if (typeof crew.manualAvailableFromMin === 'number') {
    departMin = Math.max(departMin, crew.manualAvailableFromMin);
  }

  // Compute the crew's real-time departure floor right now (independent of candidateSession.startMin)
  // so an active targetNextSetId (e.g. TRAVIS WAVE 20:30 at clock 19:05) still bounds late-night
  // candidate sessions (rejecting 21:50 when the fan asked for a slot BEFORE 20:30), while automatically
  // expiring once real festival departure time moves past explicitTarget.startMinutes (e.g. at 21:50)!
  let currentRealtimeDepartMin = effectiveClockMin;
  if (boundOriginSet) {
    currentRealtimeDepartMin = Math.max(
      currentRealtimeDepartMin,
      boundOriginSet.endMinutes,
    );
  }
  for (const set of mustSeeSets) {
    if (
      set.startMinutes <= effectiveClockMin &&
      set.endMinutes >= effectiveClockMin
    ) {
      currentRealtimeDepartMin = Math.max(
        currentRealtimeDepartMin,
        set.endMinutes,
      );
    }
  }
  if (typeof crew.manualAvailableFromMin === 'number') {
    currentRealtimeDepartMin = Math.max(
      currentRealtimeDepartMin,
      crew.manualAvailableFromMin,
    );
  }

  // Determine next concert commitment:
  // If explicitTarget is still upcoming relative to currentRealtimeDepartMin, enforce it as the
  // window deadline; once currentRealtimeDepartMin has passed explicitTarget.startMinutes, advance
  // to the next upcoming must-see concert!
  let nextConcertSet: EffectiveArtistSet | null = null;
  if (
    explicitTarget &&
    explicitTarget.startMinutes >= currentRealtimeDepartMin
  ) {
    nextConcertSet = explicitTarget;
  }

  if (!nextConcertSet) {
    for (const set of mustSeeSets) {
      if (boundOriginSet && set.id === boundOriginSet.id) continue;
      if (activePrecedingSet && set.id === activePrecedingSet.id) continue;
      if (
        set.startMinutes >= currentRealtimeDepartMin &&
        (set.startMinutes >= candidateSession.endMin ||
          set.startMinutes > departMin)
      ) {
        nextConcertSet = set;
        break;
      }
    }
  }

  const targetStageArrivalMin = nextConcertSet
    ? nextConcertSet.startMinutes - crew.bufferMinutes
    : null;

  const anchor = getZoneAnchor(originAnchorId);

  return {
    originAnchorId,
    originCoords: anchor.coords,
    originLabel: anchor.shortLabel,
    departMin,
    overlappingMustSeeSet,
    boundOriginSet,
    nextConcertSet,
    targetStageArrivalMin,
  };
}

export interface ResolvedCrewFlowWindow {
  originAnchorId: FestivalZoneId;
  originCoords: MapCoordinate;
  originLabel: string;
  departMin: number;
  boundOriginSet: EffectiveArtistSet | null;
  precedingMustSeeSet: EffectiveArtistSet | null;
  nextConcertSet: EffectiveArtistSet | null;
  targetStageArrivalMin: number | null;
  usableBudgetMinutes: number | null;
}

/**
 * Resolves effective departure origin, departure time, next concert deadline, and usable free budget
 * for continuous-flow queue routes (`create_queue_route` / flow recommendations), honoring
 * `boundOriginSetId` (`stage` + `endMinutes`) and preceding/active `mustSeeSetIds` consistently with
 * `resolveCrewScheduleWindow`.
 */
export function resolveCrewFlowWindow(params: {
  crew: CrewProfile;
  effectiveClockMin: number;
  effectiveLineup: readonly EffectiveArtistSet[];
}): ResolvedCrewFlowWindow {
  const { crew, effectiveClockMin, effectiveLineup } = params;
  const setById = new Map(effectiveLineup.map((s) => [s.id, s]));

  const boundOriginSet = crew.boundOriginSetId
    ? setById.get(crew.boundOriginSetId) ?? null
    : null;

  const mustSeeSets = crew.mustSeeSetIds
    .map((id) => setById.get(id))
    .filter((s): s is EffectiveArtistSet => Boolean(s))
    .sort(
      (a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes,
    );

  const explicitTargetCandidate =
    crew.targetNextSetId && crew.targetNextSetId !== boundOriginSet?.id
      ? setById.get(crew.targetNextSetId) ?? null
      : null;

  const baseAvailableMin =
    typeof crew.manualAvailableFromMin === 'number'
      ? Math.max(effectiveClockMin, crew.manualAvailableFromMin)
      : effectiveClockMin;

  let originAnchorId: FestivalZoneId = crew.originAnchorId;
  let departMin = effectiveClockMin;
  let precedingMustSeeSet: EffectiveArtistSet | null = null;

  for (const set of mustSeeSets) {
    if (
      explicitTargetCandidate &&
      set.id === explicitTargetCandidate.id &&
      explicitTargetCandidate.startMinutes > baseAvailableMin
    ) {
      continue;
    }
    if (set.endMinutes < effectiveClockMin) {
      continue;
    }
    const alreadyInProgress = set.startMinutes <= baseAvailableMin;
    const precedesExplicitTargetWithinBuffer = Boolean(
      explicitTargetCandidate &&
        explicitTargetCandidate.startMinutes > baseAvailableMin &&
        set.endMinutes <= explicitTargetCandidate.startMinutes &&
        set.startMinutes - crew.bufferMinutes <= baseAvailableMin,
    );
    if (alreadyInProgress || precedesExplicitTargetWithinBuffer) {
      precedingMustSeeSet = set;
    }
  }

  if (
    precedingMustSeeSet &&
    (!boundOriginSet ||
      precedingMustSeeSet.endMinutes > boundOriginSet.endMinutes)
  ) {
    originAnchorId = precedingMustSeeSet.stage;
    departMin = Math.max(effectiveClockMin, precedingMustSeeSet.endMinutes);
  } else if (boundOriginSet) {
    originAnchorId = boundOriginSet.stage;
    departMin = Math.max(effectiveClockMin, boundOriginSet.endMinutes);
  }

  if (typeof crew.manualAvailableFromMin === 'number') {
    departMin = Math.max(departMin, crew.manualAvailableFromMin);
  }

  let nextConcertSet: EffectiveArtistSet | null = null;
  if (
    explicitTargetCandidate &&
    explicitTargetCandidate.id !== precedingMustSeeSet?.id &&
    explicitTargetCandidate.startMinutes >= departMin
  ) {
    nextConcertSet = explicitTargetCandidate;
  }

  if (!nextConcertSet) {
    for (const set of mustSeeSets) {
      if (boundOriginSet && set.id === boundOriginSet.id) continue;
      if (precedingMustSeeSet && set.id === precedingMustSeeSet.id) continue;
      if (set.startMinutes >= departMin) {
        nextConcertSet = set;
        break;
      }
    }
  }

  const targetStageArrivalMin = nextConcertSet
    ? nextConcertSet.startMinutes - crew.bufferMinutes
    : null;
  const usableBudgetMinutes =
    targetStageArrivalMin !== null
      ? Math.max(0, targetStageArrivalMin - departMin)
      : null;

  const anchor = getZoneAnchor(originAnchorId);

  return {
    originAnchorId,
    originCoords: anchor.coords,
    originLabel: anchor.shortLabel,
    departMin,
    boundOriginSet,
    precedingMustSeeSet,
    nextConcertSet,
    targetStageArrivalMin,
    usableBudgetMinutes,
  };
}

function generatePermutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  const result: T[][] = [];
  for (let i = 0; i < items.length; i++) {
    const head = items[i];
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const tailPerm of generatePermutations(rest)) {
      result.push([head, ...tailPerm]);
    }
  }
  return result;
}

interface PartitionTimingResult {
  preFlowStops: FlowStopEvaluation[];
  postFlowStops: FlowStopEvaluation[];
  walkMinutesToSession: number;
  arriveAtSessionMin: number;
  cutoffMarginMin: number;
  walkMinutesAfterSession: number;
  arriveAtNextStageMin: number | null;
  concertMarginMin: number | null;
  totalWalkMinutes: number;
  bottleneckSlack: number;
}

function evaluateFlowPartitions(params: {
  originCoords: MapCoordinate;
  departOriginMin: number;
  session: SessionSlot;
  sessionVenue: LiveVenue;
  nextStage: FestivalStage | null;
  targetStageArrivalMin: number | null;
  flowVenues: readonly LiveVenue[];
  groupSize: number;
}): PartitionTimingResult {
  const {
    originCoords,
    departOriginMin,
    session,
    sessionVenue,
    nextStage,
    targetStageArrivalMin,
    flowVenues,
    groupSize,
  } = params;

  const cappedFlows = flowVenues.slice(0, 3);
  const nextStageCoords = nextStage ? STAGE_ANCHORS[nextStage].coords : null;

  const evaluateSingleSplit = (
    preList: readonly LiveVenue[],
    postList: readonly LiveVenue[],
  ): PartitionTimingResult => {
    let cursorCoords = originCoords;
    let cursorMin = departOriginMin;
    let totalWalk = 0;
    const preEvals: FlowStopEvaluation[] = [];

    for (const fv of preList) {
      const w = getWalkMinutesBetweenCoords(cursorCoords, fv.coords);
      const t = computeFlowStopTiming(fv, groupSize);
      const arr = cursorMin + w;
      const dep = arr + t.totalStayMinutes;
      totalWalk += w;
      preEvals.push({
        venueId: fv.id,
        venueName: fv.name,
        placement: 'PRE_SESSION',
        walkMinutes: w,
        queueWaitMinutes: t.queueWaitMinutes,
        serviceMinutes: t.serviceMinutes,
        dwellMinutes: t.dwellMinutes,
        totalStayMinutes: t.totalStayMinutes,
        arriveMin: arr,
        departMin: dep,
      });
      cursorCoords = fv.coords;
      cursorMin = dep;
    }

    const walkMinutesToSession = getWalkMinutesBetweenCoords(
      cursorCoords,
      sessionVenue.coords,
    );
    totalWalk += walkMinutesToSession;
    const arriveAtSessionMin = cursorMin + walkMinutesToSession;
    const cutoffMarginMin = session.checkInCutoffMin - arriveAtSessionMin;

    let postCursorCoords = sessionVenue.coords;
    let postCursorMin = session.endMin;
    const postEvals: FlowStopEvaluation[] = [];

    for (const fv of postList) {
      const w = getWalkMinutesBetweenCoords(postCursorCoords, fv.coords);
      const t = computeFlowStopTiming(fv, groupSize);
      const arr = postCursorMin + w;
      const dep = arr + t.totalStayMinutes;
      totalWalk += w;
      postEvals.push({
        venueId: fv.id,
        venueName: fv.name,
        placement: 'POST_SESSION',
        walkMinutes: w,
        queueWaitMinutes: t.queueWaitMinutes,
        serviceMinutes: t.serviceMinutes,
        dwellMinutes: t.dwellMinutes,
        totalStayMinutes: t.totalStayMinutes,
        arriveMin: arr,
        departMin: dep,
      });
      postCursorCoords = fv.coords;
      postCursorMin = dep;
    }

    let walkMinutesAfterSession = 0;
    let arriveAtNextStageMin: number | null = null;
    let concertMarginMin: number | null = null;

    if (nextStageCoords && targetStageArrivalMin !== null) {
      walkMinutesAfterSession = getWalkMinutesBetweenCoords(
        postCursorCoords,
        nextStageCoords,
      );
      totalWalk += walkMinutesAfterSession;
      arriveAtNextStageMin = postCursorMin + walkMinutesAfterSession;
      concertMarginMin = targetStageArrivalMin - arriveAtNextStageMin;
    }

    const bottleneckSlack =
      concertMarginMin !== null
        ? Math.min(cutoffMarginMin, concertMarginMin)
        : cutoffMarginMin;

    return {
      preFlowStops: preEvals,
      postFlowStops: postEvals,
      walkMinutesToSession,
      arriveAtSessionMin,
      cutoffMarginMin,
      walkMinutesAfterSession,
      arriveAtNextStageMin,
      concertMarginMin,
      totalWalkMinutes: totalWalk,
      bottleneckSlack,
    };
  };

  if (cappedFlows.length === 0) {
    return evaluateSingleSplit([], []);
  }

  const perms = generatePermutations(cappedFlows);
  let best: PartitionTimingResult | null = null;

  for (const perm of perms) {
    for (let splitIdx = 0; splitIdx <= perm.length; splitIdx++) {
      const pre = perm.slice(0, splitIdx);
      const post = perm.slice(splitIdx);
      const candidate = evaluateSingleSplit(pre, post);
      if (
        !best ||
        candidate.bottleneckSlack > best.bottleneckSlack ||
        (candidate.bottleneckSlack === best.bottleneckSlack &&
          candidate.totalWalkMinutes < best.totalWalkMinutes)
      ) {
        best = candidate;
      }
    }
  }

  return best ?? evaluateSingleSplit([], []);
}

export function verifySlotFeasibility(params: {
  crew: CrewProfile;
  session: SessionSlot;
  venues: readonly LiveVenue[];
  bookings: Record<string, BookingPass>;
  sessions?: Record<string, SessionSlot>;
  swapEscrows?: Record<string, SwapEscrow>;
  effectiveClockMin: number;
  effectiveLineup: readonly EffectiveArtistSet[];
  vacatingBookingIds?: ReadonlySet<string>;
  ignoreEscrowId?: string;
  overrideFlowVenueIds?: readonly string[];
  computeRelaxations?: boolean;
}): SlotFeasibilityEvaluation {
  const {
    crew,
    session,
    venues,
    bookings,
    sessions,
    swapEscrows,
    effectiveClockMin,
    effectiveLineup,
    vacatingBookingIds,
    ignoreEscrowId,
    overrideFlowVenueIds,
    computeRelaxations = true,
  } = params;

  const venueById = new Map(venues.map((v) => [v.id, v]));
  const sessionVenue = venueById.get(session.venueId);

  const availableSeats = getRemainingSessionSeats({
    session,
    bookings,
    swapEscrows,
    vacatingBookingIds,
    ignoreEscrowId,
  });

  const windowCtx = resolveCrewScheduleWindow({
    crew,
    effectiveClockMin,
    effectiveLineup,
    candidateSession: session,
  });

  if (!sessionVenue || !sessionVenue.isLive) {
    return {
      feasible: false,
      temporallyAndGroupCapFeasible: false,
      eligibleForStandby: false,
      failureCode: 'CAPACITY',
      deficitMinutes: 0,
      reasonRo: 'Locația nu este activă în acest moment.',
      originAnchorId: windowCtx.originAnchorId,
      originLabel: windowCtx.originLabel,
      departOriginMin: windowCtx.departMin,
      walkMinutesToSession: 0,
      arriveAtSessionMin: windowCtx.departMin,
      cutoffMarginMin: -1,
      nextConcertSet: windowCtx.nextConcertSet,
      nextStage: windowCtx.nextConcertSet?.stage ?? null,
      targetStageArrivalMin: windowCtx.targetStageArrivalMin,
      walkMinutesAfterSession: 0,
      arriveAtNextStageMin: null,
      concertMarginMin: null,
      totalWalkMinutes: 0,
      availableSeats: 0,
      preFlowStops: [],
      postFlowStops: [],
      relaxations: [],
    };
  }

  const flowIds = overrideFlowVenueIds ?? crew.chainedFlowVenueIds;
  const flowVenues = flowIds
    .map((id) => venueById.get(id))
    .filter(
      (v): v is LiveVenue =>
        Boolean(v && v.isLive && v.serviceMode === 'PARALLEL_STATIONS'),
    );

  const partition = evaluateFlowPartitions({
    originCoords: windowCtx.originCoords,
    departOriginMin: windowCtx.departMin,
    session,
    sessionVenue,
    nextStage: windowCtx.nextConcertSet?.stage ?? null,
    targetStageArrivalMin: windowCtx.targetStageArrivalMin,
    flowVenues,
    groupSize: crew.groupSize,
  });

  // 1. Atomic group max-capacity check (never split a friend group!)
  if (crew.groupSize > session.capacity) {
    return {
      feasible: false,
      temporallyAndGroupCapFeasible: false,
      eligibleForStandby: false,
      failureCode: 'CAPACITY',
      deficitMinutes: crew.groupSize - session.capacity,
      reasonRo: `Grupul are ${crew.groupSize} persoane, iar capacitatea maximă pe sesiune este ${session.capacity} (nu despărțim grupul).`,
      originAnchorId: windowCtx.originAnchorId,
      originLabel: windowCtx.originLabel,
      departOriginMin: windowCtx.departMin,
      walkMinutesToSession: partition.walkMinutesToSession,
      arriveAtSessionMin: partition.arriveAtSessionMin,
      cutoffMarginMin: partition.cutoffMarginMin,
      nextConcertSet: windowCtx.nextConcertSet,
      nextStage: windowCtx.nextConcertSet?.stage ?? null,
      targetStageArrivalMin: windowCtx.targetStageArrivalMin,
      walkMinutesAfterSession: partition.walkMinutesAfterSession,
      arriveAtNextStageMin: partition.arriveAtNextStageMin,
      concertMarginMin: partition.concertMarginMin,
      totalWalkMinutes: partition.totalWalkMinutes,
      availableSeats,
      preFlowStops: partition.preFlowStops,
      postFlowStops: partition.postFlowStops,
      relaxations: [],
    };
  }

  // 2. Clock already passed check-in cutoff or session overlapping protected concert
  if (effectiveClockMin > session.checkInCutoffMin) {
    const def = effectiveClockMin - session.checkInCutoffMin;
    return {
      feasible: false,
      temporallyAndGroupCapFeasible: false,
      eligibleForStandby: false,
      failureCode: 'CUTOFF_MISSED',
      deficitMinutes: def,
      reasonRo: `Check-in închis la ${session.cutoffHHMM} (cu 3 min înainte de start).`,
      originAnchorId: windowCtx.originAnchorId,
      originLabel: windowCtx.originLabel,
      departOriginMin: windowCtx.departMin,
      walkMinutesToSession: partition.walkMinutesToSession,
      arriveAtSessionMin: partition.arriveAtSessionMin,
      cutoffMarginMin: -def,
      nextConcertSet: windowCtx.nextConcertSet,
      nextStage: windowCtx.nextConcertSet?.stage ?? null,
      targetStageArrivalMin: windowCtx.targetStageArrivalMin,
      walkMinutesAfterSession: partition.walkMinutesAfterSession,
      arriveAtNextStageMin: partition.arriveAtNextStageMin,
      concertMarginMin: partition.concertMarginMin,
      totalWalkMinutes: partition.totalWalkMinutes,
      availableSeats,
      preFlowStops: partition.preFlowStops,
      postFlowStops: partition.postFlowStops,
      relaxations: [],
    };
  }

  if (windowCtx.overlappingMustSeeSet) {
    const ov = windowCtx.overlappingMustSeeSet;
    return {
      feasible: false,
      temporallyAndGroupCapFeasible: false,
      eligibleForStandby: false,
      failureCode: 'CONCERT_CONFLICT',
      deficitMinutes: Math.max(1, session.endMin - ov.startMinutes),
      reasonRo: `Se suprapune cu ${ov.artistName} (${ov.startHHMM}–${ov.endHHMM} · ${ov.stage}).`,
      originAnchorId: windowCtx.originAnchorId,
      originLabel: windowCtx.originLabel,
      departOriginMin: windowCtx.departMin,
      walkMinutesToSession: partition.walkMinutesToSession,
      arriveAtSessionMin: partition.arriveAtSessionMin,
      cutoffMarginMin: partition.cutoffMarginMin,
      nextConcertSet: ov,
      nextStage: ov.stage,
      targetStageArrivalMin: ov.startMinutes - crew.bufferMinutes,
      walkMinutesAfterSession: partition.walkMinutesAfterSession,
      arriveAtNextStageMin: partition.arriveAtNextStageMin,
      concertMarginMin: -Math.max(1, session.endMin - ov.startMinutes),
      totalWalkMinutes: partition.totalWalkMinutes,
      availableSeats,
      preFlowStops: partition.preFlowStops,
      postFlowStops: partition.postFlowStops,
      relaxations: [],
    };
  }

  // 2b. Prevent physical double-booking across overlapping or unreachable active reservations of the same crew
  if (sessions) {
    for (const otherBk of Object.values(bookings)) {
      if (otherBk.crewId !== crew.id) continue;
      if (otherBk.status !== 'CONFIRMED' && otherBk.status !== 'CHECKED_IN') {
        continue;
      }
      if (otherBk.sessionId === session.id) continue;
      if (vacatingBookingIds?.has(otherBk.id)) continue;

      const otherSess = sessions[otherBk.sessionId];
      if (!otherSess || otherSess.status === 'CANCELLED' || otherSess.status === 'COMPLETED') {
        continue;
      }
      const otherVenue = venueById.get(otherSess.venueId);
      const interWalk = otherVenue
        ? getWalkMinutesBetweenCoords(otherVenue.coords, sessionVenue.coords)
        : 0;

      const conflictDeficit =
        otherSess.startMin <= session.startMin
          ? otherSess.endMin + interWalk - session.checkInCutoffMin
          : session.endMin + interWalk - otherSess.checkInCutoffMin;

      if (conflictDeficit > 0) {
        return {
          feasible: false,
          temporallyAndGroupCapFeasible: false,
          eligibleForStandby: false,
          failureCode: 'CONCERT_CONFLICT',
          deficitMinutes: conflictDeficit,
          reasonRo: `Se suprapune cu rezervarea voastră activă la ${otherSess.venueName} (${otherSess.startHHMM}–${otherSess.endHHMM}).`,
          originAnchorId: windowCtx.originAnchorId,
          originLabel: windowCtx.originLabel,
          departOriginMin: windowCtx.departMin,
          walkMinutesToSession: partition.walkMinutesToSession,
          arriveAtSessionMin: partition.arriveAtSessionMin,
          cutoffMarginMin: partition.cutoffMarginMin,
          nextConcertSet: windowCtx.nextConcertSet,
          nextStage: windowCtx.nextConcertSet?.stage ?? null,
          targetStageArrivalMin: windowCtx.targetStageArrivalMin,
          walkMinutesAfterSession: partition.walkMinutesAfterSession,
          arriveAtNextStageMin: partition.arriveAtNextStageMin,
          concertMarginMin: partition.concertMarginMin,
          totalWalkMinutes: partition.totalWalkMinutes,
          availableSeats,
          preFlowStops: partition.preFlowStops,
          postFlowStops: partition.postFlowStops,
          relaxations: [],
        };
      }
    }
  }

  const cutoffOk = partition.cutoffMarginMin >= 0;
  const concertOk =
    partition.concertMarginMin === null || partition.concertMarginMin >= 0;
  const temporallyFeasible = cutoffOk && concertOk;

  const relaxations: CounterfactualRelaxation[] = [];

  if (computeRelaxations && !temporallyFeasible) {
    // Relaxation A: minimal buffer reduction B' in [5, B - 1]
    if (
      cutoffOk &&
      !concertOk &&
      partition.concertMarginMin !== null &&
      crew.bufferMinutes > 5
    ) {
      const deficit = -partition.concertMarginMin;
      const neededBuffer = crew.bufferMinutes - deficit;
      if (neededBuffer >= 5) {
        relaxations.push({
          kind: 'REDUCE_BUFFER',
          currentBufferMin: crew.bufferMinutes,
          suggestedBufferMin: neededBuffer,
          gainedMinutes: deficit,
          descriptionRo: `Cu ${neededBuffer} min rezervă înainte de ${windowCtx.nextConcertSet?.artistName ?? 'concert'} (în loc de ${crew.bufferMinutes} min), sesiunea ${session.startHHMM} încape la fix.`,
        });
      }
    }

    // Relaxation B: flow-stop substitution or removal
    if (flowVenues.length > 0) {
      const flowIdSet = new Set(flowVenues.map((f) => f.id));
      for (let idx = 0; idx < flowVenues.length; idx++) {
        const currentFlow = flowVenues[idx];
        const sameCategoryFastAlts = venues.filter(
          (v) =>
            v.isLive &&
            v.serviceMode === 'PARALLEL_STATIONS' &&
            v.category === currentFlow.category &&
            !flowIdSet.has(v.id),
        );

        let foundSub = false;
        for (const alt of sameCategoryFastAlts) {
          const altFlows = flowVenues.map((f, i) => (i === idx ? alt : f));
          const altPart = evaluateFlowPartitions({
            originCoords: windowCtx.originCoords,
            departOriginMin: windowCtx.departMin,
            session,
            sessionVenue,
            nextStage: windowCtx.nextConcertSet?.stage ?? null,
            targetStageArrivalMin: windowCtx.targetStageArrivalMin,
            flowVenues: altFlows,
            groupSize: crew.groupSize,
          });
          if (
            altPart.cutoffMarginMin >= 0 &&
            (altPart.concertMarginMin === null || altPart.concertMarginMin >= 0)
          ) {
            const saved = altPart.bottleneckSlack - partition.bottleneckSlack;
            relaxations.push({
              kind: 'SUBSTITUTE_FLOW_STOP',
              removeVenueId: currentFlow.id,
              removeVenueName: currentFlow.name,
              replaceWithVenueId: alt.id,
              replaceWithVenueName: alt.name,
              savedMinutes: Math.max(1, saved),
              descriptionRo: `Înlocuiește ${currentFlow.name} cu ${alt.name} și câștigi ${Math.max(1, saved)} min ca să prinzi tura de ${session.startHHMM}.`,
            });
            foundSub = true;
            break;
          }
        }

        if (!foundSub) {
          const withoutFlow = flowVenues.filter((_, i) => i !== idx);
          const dropPart = evaluateFlowPartitions({
            originCoords: windowCtx.originCoords,
            departOriginMin: windowCtx.departMin,
            session,
            sessionVenue,
            nextStage: windowCtx.nextConcertSet?.stage ?? null,
            targetStageArrivalMin: windowCtx.targetStageArrivalMin,
            flowVenues: withoutFlow,
            groupSize: crew.groupSize,
          });
          if (
            dropPart.cutoffMarginMin >= 0 &&
            (dropPart.concertMarginMin === null || dropPart.concertMarginMin >= 0)
          ) {
            const saved = dropPart.bottleneckSlack - partition.bottleneckSlack;
            relaxations.push({
              kind: 'DROP_FLOW_STOP',
              removeVenueId: currentFlow.id,
              removeVenueName: currentFlow.name,
              savedMinutes: Math.max(1, saved),
              descriptionRo: `Fără oprirea la ${currentFlow.name}, câștigi ${Math.max(1, saved)} min și ajungi la timp pentru ${session.startHHMM}.`,
            });
          }
        }
      }
    }
  }

  if (!cutoffOk) {
    const def = -partition.cutoffMarginMin;
    return {
      feasible: false,
      temporallyAndGroupCapFeasible: false,
      eligibleForStandby: false,
      failureCode: 'CUTOFF_MISSED',
      deficitMinutes: def,
      reasonRo: `Ajungi la ${formatFestivalMinutes(partition.arriveAtSessionMin)} (plecare ${formatFestivalMinutes(windowCtx.departMin)} din ${windowCtx.originLabel} + ${partition.walkMinutesToSession}m drum), după cutoff-ul ${session.cutoffHHMM} (−${def} min).`,
      originAnchorId: windowCtx.originAnchorId,
      originLabel: windowCtx.originLabel,
      departOriginMin: windowCtx.departMin,
      walkMinutesToSession: partition.walkMinutesToSession,
      arriveAtSessionMin: partition.arriveAtSessionMin,
      cutoffMarginMin: partition.cutoffMarginMin,
      nextConcertSet: windowCtx.nextConcertSet,
      nextStage: windowCtx.nextConcertSet?.stage ?? null,
      targetStageArrivalMin: windowCtx.targetStageArrivalMin,
      walkMinutesAfterSession: partition.walkMinutesAfterSession,
      arriveAtNextStageMin: partition.arriveAtNextStageMin,
      concertMarginMin: partition.concertMarginMin,
      totalWalkMinutes: partition.totalWalkMinutes,
      availableSeats,
      preFlowStops: partition.preFlowStops,
      postFlowStops: partition.postFlowStops,
      relaxations,
    };
  }

  if (!concertOk && partition.concertMarginMin !== null) {
    const def = -partition.concertMarginMin;
    const nextName = windowCtx.nextConcertSet?.artistName ?? 'concert';
    return {
      feasible: false,
      temporallyAndGroupCapFeasible: false,
      eligibleForStandby: false,
      failureCode: 'CONCERT_CONFLICT',
      deficitMinutes: def,
      reasonRo: `Ajungi la ${windowCtx.nextConcertSet?.stage ?? 'scenă'} la ${formatFestivalMinutes(partition.arriveAtNextStageMin ?? session.endMin)}, cu ${def} min după ținta ${formatFestivalMinutes(windowCtx.targetStageArrivalMin ?? session.endMin)} pentru ${nextName}.`,
      originAnchorId: windowCtx.originAnchorId,
      originLabel: windowCtx.originLabel,
      departOriginMin: windowCtx.departMin,
      walkMinutesToSession: partition.walkMinutesToSession,
      arriveAtSessionMin: partition.arriveAtSessionMin,
      cutoffMarginMin: partition.cutoffMarginMin,
      nextConcertSet: windowCtx.nextConcertSet,
      nextStage: windowCtx.nextConcertSet?.stage ?? null,
      targetStageArrivalMin: windowCtx.targetStageArrivalMin,
      walkMinutesAfterSession: partition.walkMinutesAfterSession,
      arriveAtNextStageMin: partition.arriveAtNextStageMin,
      concertMarginMin: partition.concertMarginMin,
      totalWalkMinutes: partition.totalWalkMinutes,
      availableSeats,
      preFlowStops: partition.preFlowStops,
      postFlowStops: partition.postFlowStops,
      relaxations,
    };
  }

  // Temporally & max-capacity feasible! Check live remaining seats:
  if (availableSeats < crew.groupSize) {
    if (computeRelaxations) {
      relaxations.push({
        kind: 'JOIN_EQUIVALENCE_STANDBY',
        equivalenceGroup: session.equivalenceGroup,
        sessionId: session.id,
        descriptionRo: `Tura ${session.startHHMM} se potrivește programului vostru, dar mai are ${availableSeats}/${session.capacity} locuri. Intrați pe lista de așteptare ca să vă prindem primul loc eliberat!`,
      });
    }
    return {
      feasible: false,
      temporallyAndGroupCapFeasible: true,
      eligibleForStandby: true,
      failureCode: 'CAPACITY',
      deficitMinutes: crew.groupSize - availableSeats,
      reasonRo: `Ocupat momentan (${availableSeats}/${session.capacity} locuri libere, aveți nevoie de ${crew.groupSize}). Compatibil pentru Standby!`,
      originAnchorId: windowCtx.originAnchorId,
      originLabel: windowCtx.originLabel,
      departOriginMin: windowCtx.departMin,
      walkMinutesToSession: partition.walkMinutesToSession,
      arriveAtSessionMin: partition.arriveAtSessionMin,
      cutoffMarginMin: partition.cutoffMarginMin,
      nextConcertSet: windowCtx.nextConcertSet,
      nextStage: windowCtx.nextConcertSet?.stage ?? null,
      targetStageArrivalMin: windowCtx.targetStageArrivalMin,
      walkMinutesAfterSession: partition.walkMinutesAfterSession,
      arriveAtNextStageMin: partition.arriveAtNextStageMin,
      concertMarginMin: partition.concertMarginMin,
      totalWalkMinutes: partition.totalWalkMinutes,
      availableSeats,
      preFlowStops: partition.preFlowStops,
      postFlowStops: partition.postFlowStops,
      relaxations,
    };
  }

  return {
    feasible: true,
    temporallyAndGroupCapFeasible: true,
    eligibleForStandby: false,
    failureCode: null,
    deficitMinutes: 0,
    reasonRo: null,
    originAnchorId: windowCtx.originAnchorId,
    originLabel: windowCtx.originLabel,
    departOriginMin: windowCtx.departMin,
    walkMinutesToSession: partition.walkMinutesToSession,
    arriveAtSessionMin: partition.arriveAtSessionMin,
    cutoffMarginMin: partition.cutoffMarginMin,
    nextConcertSet: windowCtx.nextConcertSet,
    nextStage: windowCtx.nextConcertSet?.stage ?? null,
    targetStageArrivalMin: windowCtx.targetStageArrivalMin,
    walkMinutesAfterSession: partition.walkMinutesAfterSession,
    arriveAtNextStageMin: partition.arriveAtNextStageMin,
    concertMarginMin: partition.concertMarginMin,
    totalWalkMinutes: partition.totalWalkMinutes,
    availableSeats,
    preFlowStops: partition.preFlowStops,
    postFlowStops: partition.postFlowStops,
    relaxations: [],
  };
}
