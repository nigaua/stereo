import type { FestivalStage } from '@/data/mockLineup';
import {
  CATEGORY_META,
  STAGE_ANCHORS,
  type LiveVenue,
  type MapAnchorPoint,
  type MapCoordinate,
  type VenueCategoryFilter,
} from '@/data/mockVenues';

export interface ActiveWindowContext {
  id: string;
  startHHMM: string;
  endHHMM: string;
  /** Target arrival time HH:MM at the next concert stage (start2 - buffer) */
  targetArrivalHHMM: string;
  /** Raw minutes between concert A end and concert B start */
  rawGapMinutes: number;
  /** Usable window budget W = (start2 - buffer) - end1 */
  usableBudgetMinutes: number;
  /** Concert arrival buffer B chosen by user */
  bufferMinutes: number;
  /** Direct walking minutes from Stage A to Stage B */
  directStageWalkMinutes: number;
  /** Remaining minutes after direct walk: W - directWalk */
  netFreeAfterWalkMinutes: number;
  /** True when remaining net time after walk & buffer is < 10 min ("Plimbare pe faleză") */
  isShortPromenadeGap: boolean;
  fromStage: FestivalStage;
  toStage: FestivalStage;
  fromArtist: string;
  toArtist: string;
}

export interface VenueTimingBreakdown {
  totalQueuePeople: number;
  queueWaitMinutes: number;
  groupServiceMinutes: number;
  dwellMinutes: number;
  /** Total time spent at the venue = queueWait + groupService + dwell */
  venueStayMinutes: number;
  /** Time until the group starts being served = queueWait */
  waitBeforeServiceMinutes: number;
}

export interface RankedVenueOption {
  venue: LiveVenue;
  rank: number;
  walkToVenueMinutes: number;
  timing: VenueTimingBreakdown;
  walkToConcertMinutes: number;
  /** Total minutes from currentOrigin -> venue -> nextConcertStage (or finish if free-roam) */
  legAndOnwardTotal: number;
  /** Time until group finishes at this venue (walk + venueStay) */
  legFinishMinutes: number;
  fitsInBudget: boolean;
  reserveLeftMinutes: number | null;
}

export interface ChainedStopEvaluation {
  venue: LiveVenue;
  stopIndex: number;
  walkFromPreviousMinutes: number;
  timing: VenueTimingBreakdown;
  legDurationMinutes: number;
}

export interface ChainedRouteSummary {
  stops: ChainedStopEvaluation[];
  elapsedMinutes: number;
  currentOriginCoords: MapCoordinate;
  currentOriginLabel: string;
  walkToConcertMinutes: number;
  totalChainToConcertMinutes: number;
  remainingBudgetForNextStop: number | null;
  reserveLeftMinutes: number | null;
  fitsInBudget: boolean;
}

/**
 * Deterministic festival walking duration in minutes (2 to 11 min between distinct points)
 * calibrated for NIBIRU's coastal grounds.
 */
export function getWalkMinutes(
  from: MapCoordinate,
  to: MapCoordinate,
): number {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance < 0.5) return 0;
  const rawMinutes = Math.round(distance / 9);
  return Math.max(2, Math.min(11, rawMinutes));
}

export function getStageWalkMinutes(
  fromStage: FestivalStage,
  toStage: FestivalStage,
): number {
  if (fromStage === toStage) return 0;
  return getWalkMinutes(
    STAGE_ANCHORS[fromStage].coords,
    STAGE_ANCHORS[toStage].coords,
  );
}

/**
 * Group-aware exact venue service timing formula supporting both:
 * 1) PARALLEL_STATIONS:
 *    - Free-station queue wait: floor((Q_phys + Q_app) / S) * T_serv (0 min whenever Q < S!)
 *    - Counter Group Order (groupOrderTogether = true, default for food/drinks/merch):
 *      groupService = T_serv (group orders together at first available counter)
 *    - Individual-Turn Cabin/Station (groupOrderTogether = false, default for toilet/entertainment):
 *      totalQueueAndService = ceil((Q + G) / S) * T_serv
 *      groupService = totalQueueAndService - queueWait
 *    - venueStay = queueWait + groupService + T_dwell
 * 2) BATCH_SESSION (Video Booth, Giant Wheel, VR):
 *    Calculates exact batches waited until G spots open (respecting availableSpotsNow L),
 *    plus ceil(G / C) * T_turn + T_dwell.
 */
export function computeVenueTiming(
  venue: Pick<
    LiveVenue,
    | 'serviceMode'
    | 'activeStations'
    | 'groupOrderTogether'
    | 'batchCapacity'
    | 'availableSpotsNow'
    | 'physicalQueue'
    | 'virtualQueue'
    | 'serviceMinutes'
    | 'dwellMinutes'
  >,
  groupSize: number,
): VenueTimingBreakdown {
  const G = Math.max(1, Math.round(groupSize));
  const totalQueuePeople = Math.max(
    0,
    Math.round(venue.physicalQueue + venue.virtualQueue),
  );
  const serviceMin = Math.max(1, Math.round(venue.serviceMinutes));
  const dwellMin = Math.max(0, Math.round(venue.dwellMinutes));

  if (venue.serviceMode === 'PARALLEL_STATIONS') {
    const S = Math.max(1, Math.round(venue.activeStations));
    const queueWaitMinutes = Math.floor(totalQueuePeople / S) * serviceMin;

    let groupServiceMinutes: number;
    if (venue.groupOrderTogether) {
      groupServiceMinutes = serviceMin;
    } else {
      const totalQueueAndService =
        Math.ceil((totalQueuePeople + G) / S) * serviceMin;
      groupServiceMinutes = Math.max(
        serviceMin,
        totalQueueAndService - queueWaitMinutes,
      );
    }

    const venueStayMinutes = queueWaitMinutes + groupServiceMinutes + dwellMin;

    return {
      totalQueuePeople,
      queueWaitMinutes,
      groupServiceMinutes,
      dwellMinutes: dwellMin,
      venueStayMinutes,
      waitBeforeServiceMinutes: queueWaitMinutes,
    };
  }

  // BATCH_SESSION
  const C = Math.max(1, Math.round(venue.batchCapacity));
  const L = Math.max(0, Math.min(C, Math.round(venue.availableSpotsNow)));
  const effectiveAhead = C - L + totalQueuePeople;
  const fullBatchesAhead = Math.floor(effectiveAhead / C);
  const usedInPartialBatch = effectiveAhead % C;
  const spotsLeftInPartialBatch =
    usedInPartialBatch === 0 ? C : C - usedInPartialBatch;
  const neededInFirstBatch = Math.min(G, C);

  const batchesWaited =
    usedInPartialBatch === 0
      ? fullBatchesAhead
      : spotsLeftInPartialBatch >= neededInFirstBatch
        ? fullBatchesAhead
        : fullBatchesAhead + 1;

  const queueWaitMinutes = batchesWaited * serviceMin;
  const groupServiceMinutes = Math.ceil(G / C) * serviceMin;
  const venueStayMinutes = queueWaitMinutes + groupServiceMinutes + dwellMin;

  return {
    totalQueuePeople,
    queueWaitMinutes,
    groupServiceMinutes,
    dwellMinutes: dwellMin,
    venueStayMinutes,
    waitBeforeServiceMinutes: queueWaitMinutes,
  };
}

/**
 * Evaluates a multi-stop chained itinerary (Start -> Stop 1 -> Stop 2 -> ... -> Concert Stage)
 * and computes remaining budget & origin for the next candidate stop.
 */
export function evaluateChainedRoute(params: {
  initialOrigin: MapAnchorPoint;
  stops: readonly LiveVenue[];
  groupSize: number;
  windowContext: ActiveWindowContext | null;
}): ChainedRouteSummary {
  const { initialOrigin, stops, groupSize, windowContext } = params;

  let prevCoords = initialOrigin.coords;
  let elapsedMinutes = 0;
  const evaluatedStops: ChainedStopEvaluation[] = [];

  for (let i = 0; i < stops.length; i++) {
    const venue = stops[i];
    const walkFromPreviousMinutes = getWalkMinutes(prevCoords, venue.coords);
    const timing = computeVenueTiming(venue, groupSize);
    const legDurationMinutes = walkFromPreviousMinutes + timing.venueStayMinutes;
    elapsedMinutes += legDurationMinutes;
    evaluatedStops.push({
      venue,
      stopIndex: i + 1,
      walkFromPreviousMinutes,
      timing,
      legDurationMinutes,
    });
    prevCoords = venue.coords;
  }

  const lastStop = stops.length > 0 ? stops[stops.length - 1] : null;
  const currentOriginCoords = lastStop ? lastStop.coords : initialOrigin.coords;
  const currentOriginLabel = lastStop ? lastStop.name : initialOrigin.shortLabel;

  const nextStageAnchor = windowContext
    ? STAGE_ANCHORS[windowContext.toStage]
    : null;
  const walkToConcertMinutes = nextStageAnchor
    ? getWalkMinutes(currentOriginCoords, nextStageAnchor.coords)
    : 0;

  const totalChainToConcertMinutes = elapsedMinutes + walkToConcertMinutes;
  const remainingBudgetForNextStop = windowContext
    ? windowContext.usableBudgetMinutes - elapsedMinutes
    : null;
  const reserveLeftMinutes = windowContext
    ? windowContext.usableBudgetMinutes - totalChainToConcertMinutes
    : null;
  const fitsInBudget =
    reserveLeftMinutes !== null ? reserveLeftMinutes >= 0 : true;

  return {
    stops: evaluatedStops,
    elapsedMinutes,
    currentOriginCoords,
    currentOriginLabel,
    walkToConcertMinutes,
    totalChainToConcertMinutes,
    remainingBudgetForNextStop,
    reserveLeftMinutes,
    fitsInBudget,
  };
}

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export interface RankCandidateVenuesParams {
  venues: readonly LiveVenue[];
  currentOriginCoords: MapCoordinate;
  groupSize: number;
  category: VenueCategoryFilter;
  searchQuery: string;
  excludeVenueIds?: ReadonlySet<string>;
  remainingBudgetMinutes: number | null;
  nextConcertStage: FestivalStage | null;
}

export interface RankCandidateVenuesResult {
  feasible: RankedVenueOption[];
  infeasible: RankedVenueOption[];
  offlineCount: number;
  totalMatchingCount: number;
}

/**
 * Ranks live venues for the next stop (excluding offline isLive===false venues and
 * already-chained stops), ordered ascending by legAndOnwardTotal.
 */
export function rankCandidateVenues({
  venues,
  currentOriginCoords,
  groupSize,
  category,
  searchQuery,
  excludeVenueIds,
  remainingBudgetMinutes,
  nextConcertStage,
}: RankCandidateVenuesParams): RankCandidateVenuesResult {
  const query = normalizeSearch(searchQuery);

  const matching = venues.filter((venue) => {
    if (excludeVenueIds?.has(venue.id)) return false;
    if (category !== 'all' && venue.category !== category) return false;
    if (!query) return true;
    const catMeta = CATEGORY_META[venue.category];
    const haystack = normalizeSearch(
      `${venue.name} ${venue.tagline} ${catMeta.labelRo} ${catMeta.shortLabel} ${venue.category}`,
    );
    return haystack.includes(query);
  });

  const liveVenues = matching.filter((v) => v.isLive);
  const offlineCount = matching.length - liveVenues.length;

  const nextStageCoords = nextConcertStage
    ? STAGE_ANCHORS[nextConcertStage].coords
    : null;

  const evaluated: RankedVenueOption[] = liveVenues.map((venue) => {
    const walkToVenueMinutes = getWalkMinutes(currentOriginCoords, venue.coords);
    const timing = computeVenueTiming(venue, groupSize);
    const legFinishMinutes = walkToVenueMinutes + timing.venueStayMinutes;
    const walkToConcertMinutes = nextStageCoords
      ? getWalkMinutes(venue.coords, nextStageCoords)
      : 0;
    const legAndOnwardTotal = legFinishMinutes + walkToConcertMinutes;

    const hasBudget =
      nextConcertStage !== null && remainingBudgetMinutes !== null;
    const fitsInBudget = hasBudget
      ? legAndOnwardTotal <= remainingBudgetMinutes
      : true;
    const reserveLeftMinutes = hasBudget
      ? remainingBudgetMinutes - legAndOnwardTotal
      : null;

    return {
      venue,
      rank: 0,
      walkToVenueMinutes,
      timing,
      walkToConcertMinutes,
      legAndOnwardTotal,
      legFinishMinutes,
      fitsInBudget,
      reserveLeftMinutes,
    };
  });

  const sortFn = (a: RankedVenueOption, b: RankedVenueOption) => {
    if (a.legAndOnwardTotal !== b.legAndOnwardTotal) {
      return a.legAndOnwardTotal - b.legAndOnwardTotal;
    }
    if (a.timing.queueWaitMinutes !== b.timing.queueWaitMinutes) {
      return a.timing.queueWaitMinutes - b.timing.queueWaitMinutes;
    }
    return a.venue.id.localeCompare(b.venue.id);
  };

  const feasible = evaluated
    .filter((item) => item.fitsInBudget)
    .sort(sortFn)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  const infeasible = evaluated
    .filter((item) => !item.fitsInBudget)
    .sort(sortFn)
    .map((item, idx) => ({ ...item, rank: feasible.length + idx + 1 }));

  return {
    feasible,
    infeasible,
    offlineCount,
    totalMatchingCount: matching.length,
  };
}

export function buildRoutePassCode(stops: readonly LiveVenue[]): string {
  const firstPrefix = stops[0]?.passPrefix ?? 'NIB';
  let hash = 0;
  for (const s of stops) {
    for (let i = 0; i < s.id.length; i++) {
      hash = (hash * 31 + s.id.charCodeAt(i)) % 90;
    }
  }
  return `SR-${firstPrefix}-${String(10 + hash).padStart(2, '0')}`;
}
