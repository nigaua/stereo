import { STAGE_ANCHORS, type LiveVenue } from '@/data/mockVenues';
import type { FreeWindow } from '@/lib/schedule';
import { rankCandidateVenues } from '@/utils/routeCalculator';
import {estimates} from '@/core/agent/guidance'
export function suggestions(
  win: FreeWindow,
  venues: LiveVenue[],
  groupSize: number,
  interests: string[],
  budget: number,
) {
  return rankCandidateVenues({
    venues: venues.filter(
      (v) => v.serviceMode === 'PARALLEL_STATIONS' && interests.includes(v.category),
    ),
    currentOriginCoords: STAGE_ANCHORS[win.fromStage].coords,
    groupSize,
    category: 'all',
    searchQuery: '',
    remainingBudgetMinutes: win.usableBudgetMinutes,
    nextConcertStage: win.toStage,
  })
    .feasible.map((o) => ({ ...o, cost: estimates[o.venue.id] ?? Infinity }))
    .filter((o) => o.cost <= budget);
}
