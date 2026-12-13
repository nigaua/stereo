import type { FestivalStage } from './mockLineup';

export type VenueCategory =
  | 'food'
  | 'entertainment'
  | 'toilet'
  | 'drinks'
  | 'merch';

export type VenueCategoryFilter = 'all' | VenueCategory;

export type VenueServiceMode =
  | 'PARALLEL_STATIONS'
  | 'BATCH_SESSION'
  | 'TIME_SLOTS';

export type FestivalZoneId = 'ENTRY_QR' | 'PLAZA_CENTRAL' | FestivalStage;

export interface MapCoordinate {
  /** Normalized 0..100 west-to-east festival coordinate */
  x: number;
  /** Normalized 0..100 north-to-south festival coordinate */
  y: number;
}

export interface MapAnchorPoint {
  id: FestivalZoneId;
  label: string;
  shortLabel: string;
  coords: MapCoordinate;
  heightPx: number;
}

export interface VenueTimeSlot {
  id: string;
  venueId: string;
  startHHMM: string;
  endHHMM: string;
  cutoffHHMM: string;
  /** Chronological festival minutes (16:00 = 960 .. 03:00 = 1620) */
  startMinutes: number;
  endMinutes: number;
  /** Check-in cutoff = startMinutes - 3 */
  cutoffMinutes: number;
  capacity: number;
  durationMinutes: number;
}

export interface VenueKpis {
  verifiedAttendance: number;
  standbySwapRecovered: number;
  duplicateScansBlocked: number;
}

export interface LiveVenue {
  id: string;
  name: string;
  tagline: string;
  category: VenueCategory;
  coords: MapCoordinate;
  widthPx: number;
  depthPx: number;
  heightPx: number;
  passPrefix: string;
  /** Optional equivalence group uniting interchangeable reservable experiences (e.g. twin West & East Video Booths) */
  equivalenceGroup?: string;

  /** Cold Start: starts false until a manager publishes live operational data on /staff */
  isLive: boolean;
  serviceMode: VenueServiceMode;

  /** PARALLEL_STATIONS: simultaneous open stations / cabins (S >= 1) */
  activeStations: number;
  /** PARALLEL_STATIONS: true = group places 1 shared counter order (food/drinks/merch); false = each person needs a cabin/station (toilet/entertainment) */
  groupOrderTogether: boolean;

  /** BATCH_SESSION: fixed capacity per turn (C >= 1) & open spots in next turn (0..C) */
  batchCapacity: number;
  availableSpotsNow: number;

  /** TIME_SLOTS: max group capacity per slot (never split groups) & default slot duration */
  slotCapacity: number;
  slotDurationMinutes: number;
  slots: VenueTimeSlot[];

  /** Live queues in people */
  physicalQueue: number;
  virtualQueue: number;

  /** Service / turn duration in minutes (T_serv / T_tură) */
  serviceMinutes: number;
  /** Extra dwell time spent after service (eating / chill; 0 for toilets/takeaway) */
  dwellMinutes: number;

  /** Live verified operational KPIs for this venue */
  kpis: VenueKpis;

  updatedAtMs: number;
}

export interface VenuePatchPayload {
  isLive?: boolean;
  serviceMode?: VenueServiceMode;
  activeStations?: number;
  groupOrderTogether?: boolean;
  batchCapacity?: number;
  availableSpotsNow?: number;
  slotCapacity?: number;
  slotDurationMinutes?: number;
  physicalQueue?: number;
  virtualQueue?: number;
  serviceMinutes?: number;
  dwellMinutes?: number;
}

export interface ActiveRouteStop {
  venueId: string;
  venueName: string;
  status: 'EN_ROUTE' | 'CHECKED_IN';
  verifiedCount: number | null;
  checkedInAtMs: number | null;
}

export interface ActiveRoute {
  id: string;
  passCode: string;
  clientId: string;
  groupSize: number;
  originId: FestivalZoneId;
  nextStage: FestivalStage | null;
  usableBudgetMinutes: number | null;
  windowId: string | null;
  windowStartHHMM: string | null;
  targetArrivalHHMM: string | null;
  stops: ActiveRouteStop[];
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'REPLACED';
  replacedByPassCode: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export type SlotBookingSource =
  | 'DIRECT'
  | 'WALK_IN'
  | 'STANDBY_DIRECT'
  | 'STANDBY_SWAP'
  | 'SWAP_FLEX_MOVED';

export interface SlotBooking {
  id: string;
  passCode: string;
  venueId: string;
  venueName: string;
  slotId: string;
  startHHMM: string;
  endHHMM: string;
  cutoffHHMM: string;
  startMinutes: number;
  endMinutes: number;
  cutoffMinutes: number;
  /** Null only for staff-logged WALK_IN bookings */
  clientId: string | null;
  groupSize: number;
  source: SlotBookingSource;
  currentZone: FestivalZoneId;
  availableFromMinutes: number;
  nextStage: FestivalStage | null;
  targetStageArrivalMinutes: number | null;
  openToEarlier: boolean;
  status: 'ACTIVE' | 'CHECKED_IN' | 'CANCELLED' | 'REPLACED';
  verifiedCount: number | null;
  checkedInAtMs: number | null;
  replacedByPassCode: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SlotStandbyRequest {
  id: string;
  venueId: string;
  venueName: string;
  clientId: string;
  groupSize: number;
  originZone: FestivalZoneId;
  availableFromMinutes: number;
  nextStage: FestivalStage | null;
  targetStageArrivalMinutes: number | null;
  compatibleSlotIds: string[];
  status: 'WAITING' | 'OFFERED' | 'FULFILLED' | 'CANCELLED';
  createdAtMs: number;
  updatedAtMs: number;
}

export type SwapOfferKind = 'DIRECT_STANDBY' | 'ONE_HOP_SWAP';

export interface SwapOffer {
  id: string;
  kind: SwapOfferKind;
  venueId: string;
  venueName: string;
  openSlotId: string;
  openSlotStartHHMM: string;
  openSlotEndHHMM: string;
  laterSlotId: string | null;
  laterSlotStartHHMM: string | null;
  laterSlotEndHHMM: string | null;
  flexBookingId: string | null;
  flexClientId: string | null;
  flexOldPassCode: string | null;
  flexGroupSize: number | null;
  flexAccepted: boolean;
  standbyRequestId: string;
  standbyClientId: string;
  standbyGroupSize: number;
  standbyNextStage: FestivalStage | null;
  standbyReserveMinutes: number | null;
  standbyAccepted: boolean;
  status: 'PENDING' | 'COMMITTED' | 'DECLINED' | 'WITHDRAWN';
  reasonRo: string | null;
  committedFlexPassCode: string | null;
  committedStandbyPassCode: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LiveVenuesSnapshot {
  version: number;
  serverNowMs: number;
  festivalClockMinutes: number;
  venues: LiveVenue[];
  /** Slot IDs currently occupied by an active/checked-in booking or held for a direct offer */
  occupiedSlotIds: string[];
  /** Slot IDs currently holding a booking protected in a PENDING swap offer */
  lockedSwapSlotIds: string[];
  /** Strictly scoped to the requesting clientId when scope === 'client' */
  myRoutes: ActiveRoute[];
  mySlotBookings: SlotBooking[];
  myStandbyRequests: SlotStandbyRequest[];
  myOffers: SwapOffer[];
  /** Populated ONLY when requested with role=staff */
  staffRoutes?: ActiveRoute[];
  staffSlotBookings?: SlotBooking[];
  staffStandbyRequests?: SlotStandbyRequest[];
  staffSwapOffers?: SwapOffer[];
}

export const CATEGORY_ORDER: readonly VenueCategory[] = [
  'food',
  'entertainment',
  'toilet',
  'drinks',
  'merch',
] as const;

export const CATEGORY_META: Record<
  VenueCategory,
  {
    labelRo: string;
    shortLabel: string;
    pillLabel: string;
    emoji: string;
    descriptionRo: string;
    accentHex: string;
    topHex: string;
    frontHex: string;
    sideHex: string;
    badgeClass: string;
  }
> = {
  food: {
    labelRo: 'Food & Restaurante',
    shortLabel: 'Food',
    pillLabel: '🍔 Food',
    emoji: '🍔',
    descriptionRo: 'Burgeri, tacos, ramen & mese rapide',
    accentHex: '#F59E0B',
    topHex: '#D97706',
    frontHex: '#9A4F04',
    sideHex: '#713804',
    badgeClass: 'border-amber-400/35 bg-amber-500/14 text-amber-300',
  },
  entertainment: {
    labelRo: 'Entertainment',
    shortLabel: 'Entertainment',
    pillLabel: '🎡 Entertainment',
    emoji: '🎡',
    descriptionRo: 'Video booth, roata panoramică & VR',
    accentHex: '#38BDF8',
    topHex: '#1D4ED8',
    frontHex: '#15348F',
    sideHex: '#0F2568',
    badgeClass: 'border-sky-400/35 bg-sky-500/14 text-sky-300',
  },
  toilet: {
    labelRo: 'Toalete / WC',
    shortLabel: 'Toalete',
    pillLabel: '🚻 Toalete',
    emoji: '🚻',
    descriptionRo: 'Cabine active și timp de așteptare live',
    accentHex: '#22D3EE',
    topHex: '#0891B2',
    frontHex: '#0E7490',
    sideHex: '#155E75',
    badgeClass: 'border-cyan-400/35 bg-cyan-500/14 text-cyan-200',
  },
  drinks: {
    labelRo: 'Bar & Chill',
    shortLabel: 'Bar & Chill',
    pillLabel: '🍹 Bar & Chill',
    emoji: '🍹',
    descriptionRo: 'Cocktailuri, cold brew & lounge',
    accentHex: '#10B981',
    topHex: '#059669',
    frontHex: '#046C4E',
    sideHex: '#034D38',
    badgeClass: 'border-emerald-400/35 bg-emerald-500/14 text-emerald-300',
  },
  merch: {
    labelRo: 'Merch & Drops',
    shortLabel: 'Merch',
    pillLabel: '🛍️ Merch',
    emoji: '🛍️',
    descriptionRo: 'Drop oficial NIBIRU & sneaker bar',
    accentHex: '#F43F5E',
    topHex: '#E11D48',
    frontHex: '#9F1239',
    sideHex: '#7A0E2C',
    badgeClass: 'border-rose-400/35 bg-rose-500/14 text-rose-300',
  },
};

export const ENTRY_QR_ANCHOR: MapAnchorPoint = {
  id: 'ENTRY_QR',
  label: 'Intrarea Principală (QR Scan)',
  shortLabel: 'Intrarea QR',
  coords: { x: 50, y: 92 },
  heightPx: 26,
};

export const PLAZA_ANCHOR: MapAnchorPoint = {
  id: 'PLAZA_CENTRAL',
  label: 'Plaza Centrală',
  shortLabel: 'Plaza Central',
  coords: { x: 50, y: 48 },
  heightPx: 30,
};

export const STAGE_ANCHORS: Record<FestivalStage, MapAnchorPoint> = {
  'Main Stage': {
    id: 'Main Stage',
    label: 'Main Stage',
    shortLabel: 'Main Stage',
    coords: { x: 82, y: 13 },
    heightPx: 54,
  },
  'Side Stage': {
    id: 'Side Stage',
    label: 'Side Stage',
    shortLabel: 'Side Stage',
    coords: { x: 16, y: 16 },
    heightPx: 42,
  },
  'Pulse Stage': {
    id: 'Pulse Stage',
    label: 'Pulse Stage',
    shortLabel: 'Pulse Stage',
    coords: { x: 86, y: 74 },
    heightPx: 38,
  },
};

export const ALL_STAGE_ANCHORS: MapAnchorPoint[] = [
  STAGE_ANCHORS['Main Stage'],
  STAGE_ANCHORS['Side Stage'],
  STAGE_ANCHORS['Pulse Stage'],
];

export const FESTIVAL_ZONE_OPTIONS: MapAnchorPoint[] = [
  ENTRY_QR_ANCHOR,
  PLAZA_ANCHOR,
  STAGE_ANCHORS['Main Stage'],
  STAGE_ANCHORS['Side Stage'],
  STAGE_ANCHORS['Pulse Stage'],
];

/** Default festival reference clock = 16:00 (gates open). Never compare against system wall clock! */
export const DEFAULT_FESTIVAL_CLOCK_MINUTES = 960;

export function getZoneAnchor(zoneId: FestivalZoneId): MapAnchorPoint {
  if (zoneId === 'ENTRY_QR') return ENTRY_QR_ANCHOR;
  if (zoneId === 'PLAZA_CENTRAL') return PLAZA_ANCHOR;
  return STAGE_ANCHORS[zoneId] ?? ENTRY_QR_ANCHOR;
}

export function isValidFestivalZone(value: unknown): value is FestivalZoneId {
  return (
    value === 'ENTRY_QR' ||
    value === 'PLAZA_CENTRAL' ||
    value === 'Main Stage' ||
    value === 'Side Stage' ||
    value === 'Pulse Stage'
  );
}

/** Deterministic festival walking duration in minutes (2 to 11 min between distinct points). */
export function getWalkMinutesBetweenCoords(
  from: MapCoordinate,
  to: MapCoordinate,
): number {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  if (distance < 0.5) return 0;
  const rawMinutes = Math.round(distance / 9);
  return Math.max(2, Math.min(11, rawMinutes));
}

/** Formats chronological festival minutes (960..1620) as HH:MM (e.g. 1160 -> "19:20", 1470 -> "00:30"). */
export function formatFestivalMinutes(festivalMinutes: number): string {
  const normalized = ((Math.round(festivalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Parses a festival "HH:MM" string into chronological festival minutes (16:00 = 960 .. 03:00 = 1620).
 * Hours 00..05 are treated as after midnight (+24h) so chronological comparisons never break at midnight.
 */
export function parseFestivalHHMMToMinutes(raw: string): number | null {
  const trimmed = raw.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  const adjustedHour = h < 6 ? h + 24 : h;
  const total = adjustedHour * 60 + m;
  if (total < 960 || total > 1620) {
    return null;
  }
  return total;
}

const BASE_VENUE_SEEDS: Omit<
  LiveVenue,
  | 'groupOrderTogether'
  | 'isLive'
  | 'physicalQueue'
  | 'virtualQueue'
  | 'slotCapacity'
  | 'slotDurationMinutes'
  | 'slots'
  | 'kpis'
  | 'updatedAtMs'
>[] = [
  // Food & Restaurante (3)
  {
    id: 'smash-burger-lab',
    name: 'Smash Burger Lab',
    tagline: 'Double smash burgers & cartofi condimentați',
    category: 'food',
    coords: { x: 62, y: 62 },
    widthPx: 32,
    depthPx: 24,
    heightPx: 22,
    passPrefix: 'SBL',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 2,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 3,
    dwellMinutes: 12,
  },
  {
    id: 'taco-cartel',
    name: 'Taco Cartel',
    tagline: 'Street tacos fierbinți & guacamole fresh',
    category: 'food',
    coords: { x: 48, y: 76 },
    widthPx: 30,
    depthPx: 22,
    heightPx: 20,
    passPrefix: 'TAC',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 2,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 2,
    dwellMinutes: 8,
  },
  {
    id: 'tokyo-street-ramen',
    name: 'Tokyo Street Ramen',
    tagline: 'Tonkotsu ramen & gyoza la wok',
    category: 'food',
    coords: { x: 22, y: 34 },
    widthPx: 32,
    depthPx: 24,
    heightPx: 24,
    passPrefix: 'RAM',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 2,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 4,
    dwellMinutes: 15,
  },

  // Entertainment (3)
  {
    id: 'music-video-booth',
    name: 'Music Video Booth',
    tagline: 'Filmează-ți propriul clip cu lumini de scenă',
    category: 'entertainment',
    coords: { x: 36, y: 58 },
    widthPx: 34,
    depthPx: 26,
    heightPx: 28,
    passPrefix: 'MVB',
    serviceMode: 'BATCH_SESSION',
    activeStations: 1,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 10,
    dwellMinutes: 0,
  },
  {
    id: 'nibiru-giant-wheel',
    name: 'Nibiru Giant Wheel',
    tagline: 'Roata panoramică 40m cu vedere la mare',
    category: 'entertainment',
    coords: { x: 74, y: 34 },
    widthPx: 36,
    depthPx: 36,
    heightPx: 48,
    passPrefix: 'WHL',
    serviceMode: 'BATCH_SESSION',
    activeStations: 1,
    batchCapacity: 12,
    availableSpotsNow: 6,
    serviceMinutes: 12,
    dwellMinutes: 0,
  },
  {
    id: 'vr-laser-arena',
    name: 'VR Laser Arena',
    tagline: 'Dueluri multiplayer în arenă neon',
    category: 'entertainment',
    coords: { x: 14, y: 52 },
    widthPx: 34,
    depthPx: 28,
    heightPx: 30,
    passPrefix: 'VRL',
    serviceMode: 'BATCH_SESSION',
    activeStations: 1,
    batchCapacity: 6,
    availableSpotsNow: 4,
    serviceMinutes: 15,
    dwellMinutes: 0,
  },

  // Toalete / WC (3)
  {
    id: 'toalete-nord-main',
    name: 'Toalete Zona Nord (Main)',
    tagline: 'Cabine multiple lângă Main Stage',
    category: 'toilet',
    coords: { x: 64, y: 19 },
    widthPx: 28,
    depthPx: 20,
    heightPx: 17,
    passPrefix: 'WCN',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 8,
    batchCapacity: 8,
    availableSpotsNow: 8,
    serviceMinutes: 3,
    dwellMinutes: 0,
  },
  {
    id: 'toalete-plaza-central',
    name: 'Toalete Plaza Central',
    tagline: 'Cabine în inima promenadei centrale',
    category: 'toilet',
    coords: { x: 50, y: 48 },
    widthPx: 28,
    depthPx: 20,
    heightPx: 17,
    passPrefix: 'WCP',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 6,
    batchCapacity: 6,
    availableSpotsNow: 6,
    serviceMinutes: 3,
    dwellMinutes: 0,
  },
  {
    id: 'toalete-faleza-sud',
    name: 'Toalete Faleză Sud',
    tagline: 'Acces rapid din zona Intrării & Faleză',
    category: 'toilet',
    coords: { x: 34, y: 82 },
    widthPx: 28,
    depthPx: 20,
    heightPx: 17,
    passPrefix: 'WCS',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 6,
    batchCapacity: 6,
    availableSpotsNow: 6,
    serviceMinutes: 3,
    dwellMinutes: 0,
  },

  // Bar & Chill (2)
  {
    id: 'neon-cocktail-bar',
    name: 'Neon Cocktail Bar',
    tagline: 'Signature cocktails & servire expres',
    category: 'drinks',
    coords: { x: 78, y: 52 },
    widthPx: 30,
    depthPx: 22,
    heightPx: 22,
    passPrefix: 'BAR',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 3,
    batchCapacity: 6,
    availableSpotsNow: 6,
    serviceMinutes: 2,
    dwellMinutes: 5,
  },
  {
    id: 'sunset-oasis-lounge',
    name: 'Sunset Oasis Lounge',
    tagline: 'Cold brew, mocktails & beanbags la umbră',
    category: 'drinks',
    coords: { x: 20, y: 74 },
    widthPx: 34,
    depthPx: 24,
    heightPx: 18,
    passPrefix: 'OAS',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 2,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 3,
    dwellMinutes: 15,
  },

  // Merch & Drops (2)
  {
    id: 'nibiru-official-drop-store',
    name: 'NIBIRU Official Drop Store',
    tagline: 'Hanorace, tricouri & drop-uri ediție limitată',
    category: 'merch',
    coords: { x: 48, y: 30 },
    widthPx: 36,
    depthPx: 26,
    heightPx: 26,
    passPrefix: 'DRP',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 2,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 3,
    dwellMinutes: 10,
  },
  {
    id: 'custom-sneaker-bar',
    name: 'Custom Sneaker Bar',
    tagline: 'Personalizare live cu aerograf pentru sneakerși',
    category: 'merch',
    coords: { x: 68, y: 82 },
    widthPx: 30,
    depthPx: 22,
    heightPx: 21,
    passPrefix: 'SNK',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 1,
    batchCapacity: 2,
    availableSpotsNow: 2,
    serviceMinutes: 5,
    dwellMinutes: 10,
  },
];

/** Creates a strict Cold Start catalog where every venue begins offline (isLive: false) with 0 slots and 0 KPIs. */
export function createColdStartVenues(nowMs = Date.now()): LiveVenue[] {
  return BASE_VENUE_SEEDS.map((seed) => ({
    ...seed,
    groupOrderTogether:
      seed.category === 'food' ||
      seed.category === 'drinks' ||
      seed.category === 'merch',
    isLive: false,
    slotCapacity: seed.batchCapacity,
    slotDurationMinutes: Math.max(5, seed.serviceMinutes),
    slots: [],
    physicalQueue: 0,
    virtualQueue: 0,
    kpis: {
      verifiedAttendance: 0,
      standbySwapRecovered: 0,
      duplicateScansBlocked: 0,
    },
    updatedAtMs: nowMs,
  }));
}

/**
 * 14-venue hybrid catalog powering the unified spatio-temporal solver:
 * - Twin equivalent Music Video Booths (West & East) + VR Laser Arena + Giant Wheel + Custom Sneaker Bar as discrete BATCH_SESSION experiences
 * - 9 continuous-flow PARALLEL_STATIONS venues (Food, Bars, Toilets, Merch)
 */
const HYBRID_VENUE_SEEDS: Array<
  Omit<
    LiveVenue,
    | 'groupOrderTogether'
    | 'isLive'
    | 'physicalQueue'
    | 'virtualQueue'
    | 'slotCapacity'
    | 'slotDurationMinutes'
    | 'slots'
    | 'kpis'
    | 'updatedAtMs'
  > & { defaultLiveQueue?: number }
> = [
  // Food & Restaurante (3 — PARALLEL_STATIONS)
  {
    id: 'smash-burger-lab',
    name: 'Smash Burger Lab',
    tagline: 'Double smash burgers & cartofi condimentați',
    category: 'food',
    coords: { x: 62, y: 62 },
    widthPx: 32,
    depthPx: 24,
    heightPx: 22,
    passPrefix: 'SBL',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 2,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 3,
    dwellMinutes: 12,
    defaultLiveQueue: 5,
  },
  {
    id: 'taco-cartel',
    name: 'Taco Cartel',
    tagline: 'Street tacos fierbinți & guacamole fresh',
    category: 'food',
    coords: { x: 48, y: 76 },
    widthPx: 30,
    depthPx: 22,
    heightPx: 20,
    passPrefix: 'TAC',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 3,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 2,
    dwellMinutes: 8,
    defaultLiveQueue: 2,
  },
  {
    id: 'tokyo-street-ramen',
    name: 'Tokyo Street Ramen',
    tagline: 'Tonkotsu ramen & gyoza la wok',
    category: 'food',
    coords: { x: 22, y: 34 },
    widthPx: 32,
    depthPx: 24,
    heightPx: 24,
    passPrefix: 'RAM',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 2,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 4,
    dwellMinutes: 15,
    defaultLiveQueue: 6,
  },

  // Entertainment (4 — twin equivalent Video Booths West & East, Giant Wheel, VR Arena)
  {
    id: 'music-video-booth-west',
    name: 'Music Video Booth West',
    tagline: 'Studio video cu lumini de scenă · Zona Sud-Vest (echivalent cu East)',
    category: 'entertainment',
    coords: { x: 10, y: 84 },
    widthPx: 34,
    depthPx: 26,
    heightPx: 28,
    passPrefix: 'MVBW',
    equivalenceGroup: 'video-booth',
    serviceMode: 'BATCH_SESSION',
    activeStations: 1,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 10,
    dwellMinutes: 0,
    defaultLiveQueue: 0,
  },
  {
    id: 'music-video-booth-east',
    name: 'Music Video Booth East',
    tagline: 'Studio video cu lumini de scenă · Promenada Vest-Centru (echivalent cu West)',
    category: 'entertainment',
    coords: { x: 28, y: 58 },
    widthPx: 34,
    depthPx: 26,
    heightPx: 28,
    passPrefix: 'MVBE',
    equivalenceGroup: 'video-booth',
    serviceMode: 'BATCH_SESSION',
    activeStations: 1,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 10,
    dwellMinutes: 0,
    defaultLiveQueue: 0,
  },
  {
    id: 'nibiru-giant-wheel',
    name: 'Nibiru Giant Wheel',
    tagline: 'Roata panoramică 40m cu vedere la mare',
    category: 'entertainment',
    coords: { x: 74, y: 34 },
    widthPx: 36,
    depthPx: 36,
    heightPx: 48,
    passPrefix: 'WHL',
    equivalenceGroup: 'giant-wheel',
    serviceMode: 'BATCH_SESSION',
    activeStations: 1,
    batchCapacity: 12,
    availableSpotsNow: 8,
    serviceMinutes: 12,
    dwellMinutes: 0,
    defaultLiveQueue: 0,
  },
  {
    id: 'vr-laser-arena',
    name: 'VR Laser Arena',
    tagline: 'Dueluri multiplayer în arenă neon',
    category: 'entertainment',
    coords: { x: 14, y: 52 },
    widthPx: 34,
    depthPx: 28,
    heightPx: 30,
    passPrefix: 'VRL',
    equivalenceGroup: 'vr-arena',
    serviceMode: 'BATCH_SESSION',
    activeStations: 1,
    batchCapacity: 6,
    availableSpotsNow: 6,
    serviceMinutes: 15,
    dwellMinutes: 0,
    defaultLiveQueue: 0,
  },

  // Toalete / WC (3 — PARALLEL_STATIONS)
  {
    id: 'toalete-nord-main',
    name: 'Toalete Zona Nord (Main)',
    tagline: 'Cabine multiple lângă Main Stage',
    category: 'toilet',
    coords: { x: 64, y: 19 },
    widthPx: 28,
    depthPx: 20,
    heightPx: 17,
    passPrefix: 'WCN',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 8,
    batchCapacity: 8,
    availableSpotsNow: 8,
    serviceMinutes: 3,
    dwellMinutes: 0,
    defaultLiveQueue: 4,
  },
  {
    id: 'toalete-plaza-central',
    name: 'Toalete Plaza Central',
    tagline: 'Cabine în inima promenadei centrale',
    category: 'toilet',
    coords: { x: 50, y: 48 },
    widthPx: 28,
    depthPx: 20,
    heightPx: 17,
    passPrefix: 'WCP',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 6,
    batchCapacity: 6,
    availableSpotsNow: 6,
    serviceMinutes: 3,
    dwellMinutes: 0,
    defaultLiveQueue: 3,
  },
  {
    id: 'toalete-faleza-sud',
    name: 'Toalete Faleză Sud',
    tagline: 'Acces rapid din zona Intrării & Faleză',
    category: 'toilet',
    coords: { x: 34, y: 82 },
    widthPx: 28,
    depthPx: 20,
    heightPx: 17,
    passPrefix: 'WCS',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 6,
    batchCapacity: 6,
    availableSpotsNow: 6,
    serviceMinutes: 3,
    dwellMinutes: 0,
    defaultLiveQueue: 2,
  },

  // Bar & Chill (2 — PARALLEL_STATIONS)
  {
    id: 'neon-cocktail-bar',
    name: 'Neon Cocktail Bar',
    tagline: 'Signature cocktails & servire expres',
    category: 'drinks',
    coords: { x: 78, y: 52 },
    widthPx: 30,
    depthPx: 22,
    heightPx: 22,
    passPrefix: 'BAR',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 3,
    batchCapacity: 6,
    availableSpotsNow: 6,
    serviceMinutes: 2,
    dwellMinutes: 5,
    defaultLiveQueue: 4,
  },
  {
    id: 'sunset-oasis-lounge',
    name: 'Sunset Oasis Lounge',
    tagline: 'Cold brew, mocktails & beanbags la umbră',
    category: 'drinks',
    coords: { x: 20, y: 74 },
    widthPx: 34,
    depthPx: 24,
    heightPx: 18,
    passPrefix: 'OAS',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 2,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 3,
    dwellMinutes: 15,
    defaultLiveQueue: 2,
  },

  // Merch & Drops (1 PARALLEL_STATIONS + 1 BATCH_SESSION)
  {
    id: 'nibiru-official-drop-store',
    name: 'NIBIRU Official Drop Store',
    tagline: 'Hanorace, tricouri & drop-uri ediție limitată',
    category: 'merch',
    coords: { x: 48, y: 30 },
    widthPx: 36,
    depthPx: 26,
    heightPx: 26,
    passPrefix: 'DRP',
    serviceMode: 'PARALLEL_STATIONS',
    activeStations: 2,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 3,
    dwellMinutes: 10,
    defaultLiveQueue: 3,
  },
  {
    id: 'custom-sneaker-bar',
    name: 'Custom Sneaker Bar',
    tagline: 'Sesiuni private de personalizare cu aerograf pentru sneakerși',
    category: 'merch',
    coords: { x: 68, y: 82 },
    widthPx: 30,
    depthPx: 22,
    heightPx: 21,
    passPrefix: 'SNK',
    equivalenceGroup: 'sneaker-custom',
    serviceMode: 'BATCH_SESSION',
    activeStations: 1,
    batchCapacity: 4,
    availableSpotsNow: 4,
    serviceMinutes: 15,
    dwellMinutes: 0,
    defaultLiveQueue: 0,
  },
];

export function createHybridCatalogVenues(
  nowMs = Date.now(),
  isLive = true,
): LiveVenue[] {
  return HYBRID_VENUE_SEEDS.map(({ defaultLiveQueue = 0, ...seed }) => ({
    ...seed,
    groupOrderTogether:
      seed.serviceMode === 'PARALLEL_STATIONS' &&
      (seed.category === 'food' ||
        seed.category === 'drinks' ||
        seed.category === 'merch'),
    isLive,
    slotCapacity: seed.batchCapacity,
    slotDurationMinutes: Math.max(5, seed.serviceMinutes),
    slots: [],
    physicalQueue: isLive ? defaultLiveQueue : 0,
    virtualQueue: 0,
    kpis: {
      verifiedAttendance: 0,
      standbySwapRecovered: 0,
      duplicateScansBlocked: 0,
    },
    updatedAtMs: nowMs,
  }));
}
