import {
  FESTIVAL_ZONES,
  type BoothZone,
  type FestivalZone,
  getWalkMinutes,
  hhmmToMinutes,
  minutesToHHMM,
} from '../src/shared/types';

export { FESTIVAL_ZONES, getWalkMinutes, hhmmToMinutes, minutesToHHMM };
export type { BoothZone, FestivalZone };

export interface WalkingEdge {
  from: FestivalZone;
  to: FestivalZone;
  minutes: number;
}

export const DIRECT_WALKING_EDGES: WalkingEdge[] = [
  { from: 'Side Stage', to: 'West Booth', minutes: 8 },
  { from: 'Side Stage', to: 'East Booth', minutes: 5 },
  { from: 'Plaza', to: 'West Booth', minutes: 6 },
  { from: 'Plaza', to: 'East Booth', minutes: 7 },
  { from: 'East Booth', to: 'Main Stage', minutes: 8 },
  { from: 'West Booth', to: 'Main Stage', minutes: 6 },
  { from: 'Side Stage', to: 'Main Stage', minutes: 10 },
  { from: 'Plaza', to: 'Main Stage', minutes: 5 },
];

export function isValidFestivalZone(value: unknown): value is FestivalZone {
  return typeof value === 'string' && (FESTIVAL_ZONES as readonly string[]).includes(value);
}
