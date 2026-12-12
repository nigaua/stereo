export type FestivalZone = 'Side Stage' | 'Main Stage' | 'Plaza' | 'West Booth' | 'East Booth';
export type BoothZone = 'West Booth' | 'East Booth';

export const FESTIVAL_ZONES: FestivalZone[] = [
  'Side Stage',
  'Main Stage',
  'Plaza',
  'West Booth',
  'East Booth',
];

export interface FestivalShow {
  id: 'show_side' | 'show_main' | string;
  stage: 'Side Stage' | 'Main Stage';
  title: string;
  kind: 'END' | 'START';
  timeMinutes: number;
}

export interface ActivitySession {
  id: 'west_1920' | 'east_1950' | string;
  boothZone: BoothZone;
  title: string;
  startTime: number;
  endTime: number;
  cutoffTime: number;
  capacity: number;
}

export type BookingSource = 'INITIAL' | 'DIRECT' | 'WALK_IN' | 'STANDBY_DIRECT' | 'STANDBY_SWAP';
export type BookingStatus = 'ACTIVE' | 'CHECKED_IN' | 'CANCELLED' | 'SWAPPED_OUT';

export interface BookingRecord {
  id: string;
  sessionId: string;
  groupName: string;
  groupSize: number;
  passCode: string;
  currentZone: FestivalZone;
  flexible: boolean;
  status: BookingStatus;
  source: BookingSource;
  verifiedCount: number | null;
  checkedInAt: number | null;
  replacedByPassCode: string | null;
  onwardStage: FestivalZone | null;
  onwardShowId: string | null;
  bufferMinutes: number | null;
  createdAtClock: number;
  lockedByOfferId: string | null;
}

export interface GroupPlanInput {
  groupName: string;
  groupSize: number;
  originZone: FestivalZone;
  stayUntilEnd: boolean;
  stayUntilShowId: string | null;
  availableFrom: number;
  nextStage: FestivalZone | null;
  nextShowId: string | null;
  nextShowTime: number | null;
  bufferMinutes: number;
  targetArrival: number | null;
}

export interface SessionEvaluation {
  sessionId: string;
  boothZone: BoothZone;
  sessionTitle: string;
  startTime: number;
  endTime: number;
  cutoffTime: number;
  eligible: boolean;
  rejectionStep: 'CAPACITY' | 'CUTOFF' | 'CONCERT' | null;
  isOpen: boolean;
  bookedPlaces: number;
  remainingPlaces: number;
  capacity: number;
  departTime: number;
  walkToBooth: number;
  boothArrival: number;
  walkToStage: number | null;
  stageArrival: number | null;
  targetArrival: number | null;
  reserveMinutes: number | null;
  explanationRo: string;
  routeTimelineRo: string;
}

export type StandbyStatus = 'WAITING' | 'OFFERED' | 'FULFILLED' | 'CANCELLED';

export interface StandbyRequestRecord {
  id: string;
  groupName: string;
  groupSize: number;
  originZone: FestivalZone;
  stayUntilEnd: boolean;
  stayUntilShowId: string | null;
  availableFrom: number;
  nextStage: FestivalZone | null;
  nextShowId: string | null;
  nextShowTime: number | null;
  bufferMinutes: number;
  targetArrival: number | null;
  status: StandbyStatus;
  assignedPassCode: string | null;
  createdAtClock: number;
  createdAtMs: number;
  evaluations: SessionEvaluation[];
}

export type SwapOfferKind = 'DIRECT_STANDBY' | 'ONE_HOP_SWAP';
export type SwapOfferStatus = 'PENDING' | 'COMPLETED' | 'DECLINED' | 'WITHDRAWN';
export type SwapResolutionCode = 'COMPLETED' | 'DECLINED' | 'EXPIRED' | 'CONFLICT' | 'WALK_IN' | null;

export interface SwapOfferRecord {
  id: string;
  kind: SwapOfferKind;
  status: SwapOfferStatus;
  resolutionCode: SwapResolutionCode;
  openedSessionId: string;
  targetSessionId: string;
  flexBookingId: string | null;
  flexPassCode: string | null;
  flexGroupName: string | null;
  standbyRequestId: string;
  standbyGroupName: string;
  offerATextRo: string | null;
  offerBTextRo: string;
  flexAccepted: boolean;
  standbyAccepted: boolean;
  expiresAtMs: number;
  explanationRo: string | null;
  newFlexPassCode: string | null;
  newStandbyPassCode: string | null;
  createdAtClock: number;
  createdAtMs: number;
}

export interface SponsorKpis {
  totalCapacity: number;
  bookedPlaces: number;
  verifiedAttendance: number;
  walkInAttendance: number;
  standbyRecoveredPlaces: number;
  duplicateScansBlocked: number;
}

export interface FestivalSnapshot {
  festivalClock: number;
  resetEpoch: number;
  serverNowMs: number;
  lanOrigin: string;
  shows: FestivalShow[];
  sessions: ActivitySession[];
  bookings: BookingRecord[];
  standbyRequests: StandbyRequestRecord[];
  swapOffers: SwapOfferRecord[];
  kpis: SponsorKpis;
}

export interface ParsePlanResponse {
  plan: GroupPlanInput;
  evaluations: SessionEvaluation[];
  parserSource: 'AI' | 'FALLBACK';
}

export interface CheckInResponse {
  ok: boolean;
  duplicate: boolean;
  messageRo: string;
  booking: BookingRecord | null;
  snapshot: FestivalSnapshot;
}

export interface PassDetailResponse {
  booking: BookingRecord;
  session: ActivitySession;
  onwardWalkMinutes: number | null;
  onwardArrivalMinutes: number | null;
  onwardTargetMinutes: number | null;
  onwardReserveMinutes: number | null;
  pendingOffer: SwapOfferRecord | null;
  latestResolvedOffer: SwapOfferRecord | null;
  snapshot: FestivalSnapshot;
}

const WALKING_DISTANCES: Record<FestivalZone, Record<FestivalZone, number>> = {
  'Side Stage': {
    'Side Stage': 0,
    'Main Stage': 10,
    'Plaza': 12,
    'West Booth': 8,
    'East Booth': 5,
  },
  'Main Stage': {
    'Side Stage': 10,
    'Main Stage': 0,
    'Plaza': 5,
    'West Booth': 6,
    'East Booth': 8,
  },
  'Plaza': {
    'Side Stage': 12,
    'Main Stage': 5,
    'Plaza': 0,
    'West Booth': 6,
    'East Booth': 7,
  },
  'West Booth': {
    'Side Stage': 8,
    'Main Stage': 6,
    'Plaza': 6,
    'West Booth': 0,
    'East Booth': 13,
  },
  'East Booth': {
    'Side Stage': 5,
    'Main Stage': 8,
    'Plaza': 7,
    'West Booth': 13,
    'East Booth': 0,
  },
};

export function getWalkMinutes(from: FestivalZone, to: FestivalZone): number {
  const row = WALKING_DISTANCES[from];
  if (!row || typeof row[to] !== 'number') {
    throw new Error(`Invalid festival zone walk lookup: ${String(from)} -> ${String(to)}`);
  }
  return row[to];
}

export function minutesToHHMM(mins: number): string {
  const total = Math.round(mins);
  const normalized = ((total % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function hhmmToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) {
    throw new Error(`Format de oră invalid: "${hhmm}". Folosiți HH:MM.`);
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error(`Ora "${hhmm}" este în afara intervalului 00:00 - 23:59.`);
  }
  return hours * 60 + minutes;
}
