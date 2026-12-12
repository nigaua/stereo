import type { FestivalStage } from '@/data/mockLineup';
import {
  STAGE_ANCHORS,
  type MapAnchorPoint,
  type MapCoordinate,
  type VenueCategoryFilter,
  type VenueItem,
} from '@/data/mockVenues';

export interface ActiveWindowContext {
  id: string;
  startHHMM: string;
  endHHMM: string;
  windowMinutes: number;
  fromStage: FestivalStage;
  toStage: FestivalStage;
  fromArtist: string;
  toArtist: string;
}

export interface RankedVenueResult {
  venue: VenueItem;
  rank: number;
  walkMinutes: number;
  queueWaitMinutes: number;
  activityDurationMinutes: number;
  timeToEnterMinutes: number;
  totalCompletionMinutes: number;
  walkToNextStageMinutes: number | null;
  totalWithOnwardWalk: number | null;
  fitsInWindow: boolean;
  bufferLeftMinutes: number | null;
}

/**
 * Deterministic festival walking duration in minutes (2 to 11 min between distinct points)
 * calibrated for NIBIRU's coastal promenade footprint.
 */
export function computeWalkMinutes(
  from: MapCoordinate,
  to: MapCoordinate,
): number {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance < 0.5) return 0;
  const rawMinutes = Math.round(distance / 9);
  return Math.max(2, Math.min(11, rawMinutes));
}

export function computeQueueWaitMinutes(
  peopleInQueue: number,
  throughputPerMin: number,
): number {
  const safeQueue = Math.max(0, peopleInQueue);
  const safeThroughput = Math.max(0.1, throughputPerMin);
  return Math.round(safeQueue / safeThroughput);
}

export interface CalculateVenueRankingParams {
  venues: readonly VenueItem[];
  startPoint: MapAnchorPoint;
  category: VenueCategoryFilter;
  windowContext?: ActiveWindowContext | null;
}

/**
 * Computes deterministic walk + queue + activity times for every venue in the selected category
 * and sorts ascending by fastest total completion (demoting venues that exceed the concert window).
 */
export function calculateVenueRanking({
  venues,
  startPoint,
  category,
  windowContext = null,
}: CalculateVenueRankingParams): RankedVenueResult[] {
  const filtered =
    category === 'all'
      ? venues
      : venues.filter((venue) => venue.category === category);

  const nextStageAnchor = windowContext
    ? STAGE_ANCHORS[windowContext.toStage]
    : null;

  const evaluated = filtered.map((venue) => {
    const walkMinutes = computeWalkMinutes(startPoint.coords, venue.coords);
    const queueWaitMinutes = computeQueueWaitMinutes(
      venue.peopleInQueue,
      venue.throughputPerMin,
    );
    const activityDurationMinutes = venue.activityDurationMin;
    const timeToEnterMinutes = walkMinutes + queueWaitMinutes;
    const totalCompletionMinutes =
      walkMinutes + queueWaitMinutes + activityDurationMinutes;

    const walkToNextStageMinutes = nextStageAnchor
      ? computeWalkMinutes(venue.coords, nextStageAnchor.coords)
      : null;

    const totalWithOnwardWalk =
      walkToNextStageMinutes !== null
        ? totalCompletionMinutes + walkToNextStageMinutes
        : null;

    const fitsInWindow =
      windowContext && totalWithOnwardWalk !== null
        ? totalWithOnwardWalk <= windowContext.windowMinutes
        : true;

    const bufferLeftMinutes =
      windowContext && totalWithOnwardWalk !== null
        ? windowContext.windowMinutes - totalWithOnwardWalk
        : null;

    return {
      venue,
      rank: 0,
      walkMinutes,
      queueWaitMinutes,
      activityDurationMinutes,
      timeToEnterMinutes,
      totalCompletionMinutes,
      walkToNextStageMinutes,
      totalWithOnwardWalk,
      fitsInWindow,
      bufferLeftMinutes,
    };
  });

  evaluated.sort((a, b) => {
    if (a.fitsInWindow !== b.fitsInWindow) {
      return a.fitsInWindow ? -1 : 1;
    }
    if (a.totalCompletionMinutes !== b.totalCompletionMinutes) {
      return a.totalCompletionMinutes - b.totalCompletionMinutes;
    }
    if (a.timeToEnterMinutes !== b.timeToEnterMinutes) {
      return a.timeToEnterMinutes - b.timeToEnterMinutes;
    }
    return a.venue.id.localeCompare(b.venue.id);
  });

  return evaluated.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));
}

export function buildMockPassCode(venue: VenueItem): string {
  let hash = 0;
  for (let i = 0; i < venue.id.length; i++) {
    hash = (hash * 31 + venue.id.charCodeAt(i)) % 90;
  }
  const suffix = String(10 + hash).padStart(2, '0');
  return `SR-${venue.passPrefix}-${suffix}`;
}
