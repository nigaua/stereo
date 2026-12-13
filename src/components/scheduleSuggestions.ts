import { STAGE_ANCHORS, type LiveVenue } from '@/data/mockVenues';
import type { FreeWindow } from '@/lib/schedule';
import { rankCandidateVenues } from '@/utils/routeCalculator';
// Illustrative per-person spend, never presented as a merchant quote.
const estimates: Record<string, number> = {
  'smash-burger-lab': 45,
  'taco-cartel': 35,
  'tokyo-street-ramen': 55,
  'music-video-booth': 0,
  'nibiru-giant-wheel': 30,
  'vr-laser-arena': 40,
  'neon-cocktail-bar': 35,
  'sunset-oasis-lounge': 20,
  'nibiru-official-drop-store': 100,
  'custom-sneaker-bar': 80,
};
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
