import type { FestivalStage } from '@/data/mockLineup';

export type VenueCategory = 'entertainment' | 'food' | 'drinks' | 'merch';

export type VenueCategoryFilter = 'all' | VenueCategory;

export interface MapCoordinate {
  /** Normalized 0..100 west-to-east festival coordinate */
  x: number;
  /** Normalized 0..100 north-to-south festival coordinate */
  y: number;
}

export interface MapAnchorPoint {
  id: 'ENTRY_QR' | FestivalStage;
  label: string;
  shortLabel: string;
  coords: MapCoordinate;
  heightPx: number;
}

export interface VenueItem {
  id: string;
  name: string;
  tagline: string;
  category: VenueCategory;
  coords: MapCoordinate;
  /** 3D block visual dimensions in isometric map space */
  widthPx: number;
  depthPx: number;
  heightPx: number;
  /** Actual experience or eating duration in minutes */
  activityDurationMin: number;
  /** Live queue headcount (editable by Step 3 Staff Dashboard) */
  peopleInQueue: number;
  /** Visitors served per minute (editable by Step 3 Staff Dashboard) */
  throughputPerMin: number;
  /** Short 3-letter venue code used for mock check-in pass preview */
  passPrefix: string;
}

export const CATEGORY_META: Record<
  VenueCategory,
  {
    labelRo: string;
    pillLabel: string;
    accentHex: string;
    topHex: string;
    frontHex: string;
    sideHex: string;
    badgeClass: string;
  }
> = {
  entertainment: {
    labelRo: 'Entertainment',
    pillLabel: '🎡 Entertainment',
    accentHex: '#38BDF8',
    topHex: '#1D4ED8',
    frontHex: '#15348F',
    sideHex: '#0F2568',
    badgeClass: 'border-sky-400/35 bg-sky-500/14 text-sky-300',
  },
  food: {
    labelRo: 'Restaurante & Food',
    pillLabel: '🍔 Restaurante',
    accentHex: '#F59E0B',
    topHex: '#D97706',
    frontHex: '#9A4F04',
    sideHex: '#713804',
    badgeClass: 'border-amber-400/35 bg-amber-500/14 text-amber-300',
  },
  drinks: {
    labelRo: 'Bar & Chill',
    pillLabel: '🍹 Bar & Chill',
    accentHex: '#10B981',
    topHex: '#059669',
    frontHex: '#046C4E',
    sideHex: '#034D38',
    badgeClass: 'border-emerald-400/35 bg-emerald-500/14 text-emerald-300',
  },
  merch: {
    labelRo: 'Merch & Shops',
    pillLabel: '🛍️ Merch',
    accentHex: '#F43F5E',
    topHex: '#E11D48',
    frontHex: '#9F1239',
    sideHex: '#7A0E2C',
    badgeClass: 'border-rose-400/35 bg-rose-500/14 text-rose-300',
  },
};

export const CATEGORY_FILTERS: ReadonlyArray<{
  id: VenueCategoryFilter;
  label: string;
}> = [
  { id: 'all', label: '⚡ Toate' },
  { id: 'entertainment', label: '🎡 Entertainment' },
  { id: 'food', label: '🍔 Restaurante' },
  { id: 'drinks', label: '🍹 Bar & Chill' },
  { id: 'merch', label: '🛍️ Merch' },
] as const;

export const ENTRY_QR_ANCHOR: MapAnchorPoint = {
  id: 'ENTRY_QR',
  label: 'Intrarea Principală (QR Scan)',
  shortLabel: 'Intrarea QR',
  coords: { x: 50, y: 91 },
  heightPx: 26,
};

export const STAGE_ANCHORS: Record<FestivalStage, MapAnchorPoint> = {
  'Main Stage': {
    id: 'Main Stage',
    label: 'Main Stage',
    shortLabel: 'Main Stage',
    coords: { x: 80, y: 14 },
    heightPx: 54,
  },
  'Side Stage': {
    id: 'Side Stage',
    label: 'Side Stage',
    shortLabel: 'Side Stage',
    coords: { x: 18, y: 18 },
    heightPx: 42,
  },
  'Pulse Stage': {
    id: 'Pulse Stage',
    label: 'Pulse Stage',
    shortLabel: 'Pulse Stage',
    coords: { x: 84, y: 74 },
    heightPx: 38,
  },
};

export const ALL_STAGE_ANCHORS: MapAnchorPoint[] = [
  STAGE_ANCHORS['Main Stage'],
  STAGE_ANCHORS['Side Stage'],
  STAGE_ANCHORS['Pulse Stage'],
];

export const INITIAL_MOCK_VENUES: VenueItem[] = [
  // Entertainment (3)
  {
    id: 'music-video-booth',
    name: 'Music Video Booth',
    tagline: 'Filmează-ți propriul clip cu lumini de scenă',
    category: 'entertainment',
    coords: { x: 38, y: 62 },
    widthPx: 34,
    depthPx: 26,
    heightPx: 28,
    activityDurationMin: 10,
    peopleInQueue: 6,
    throughputPerMin: 0.8,
    passPrefix: 'MVB',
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
    activityDurationMin: 12,
    peopleInQueue: 28,
    throughputPerMin: 1.5,
    passPrefix: 'WHL',
  },
  {
    id: 'vr-laser-arena',
    name: 'VR Laser Arena',
    tagline: 'Dueluri multiplayer în arenă neon',
    category: 'entertainment',
    coords: { x: 18, y: 52 },
    widthPx: 34,
    depthPx: 28,
    heightPx: 30,
    activityDurationMin: 15,
    peopleInQueue: 10,
    throughputPerMin: 1.0,
    passPrefix: 'VRL',
  },

  // Food (3)
  {
    id: 'smash-burger-lab',
    name: 'Smash Burger Lab',
    tagline: 'Double smash burgers & cartofi condimentați',
    category: 'food',
    coords: { x: 64, y: 62 },
    widthPx: 32,
    depthPx: 24,
    heightPx: 22,
    activityDurationMin: 12,
    peopleInQueue: 14,
    throughputPerMin: 1.8,
    passPrefix: 'SBL',
  },
  {
    id: 'taco-cartel',
    name: 'Taco Cartel',
    tagline: 'Street tacos fierbinți & guacamole fresh',
    category: 'food',
    coords: { x: 52, y: 74 },
    widthPx: 30,
    depthPx: 22,
    heightPx: 20,
    activityDurationMin: 8,
    peopleInQueue: 5,
    throughputPerMin: 1.5,
    passPrefix: 'TAC',
  },
  {
    id: 'tokyo-street-ramen',
    name: 'Tokyo Street Ramen',
    tagline: 'Tonkotsu ramen & gyoza la wok',
    category: 'food',
    coords: { x: 24, y: 34 },
    widthPx: 32,
    depthPx: 24,
    heightPx: 24,
    activityDurationMin: 15,
    peopleInQueue: 18,
    throughputPerMin: 1.2,
    passPrefix: 'RAM',
  },

  // Drinks (2)
  {
    id: 'neon-cocktail-bar',
    name: 'Neon Cocktail Bar',
    tagline: 'Signature cocktails & servire expres',
    category: 'drinks',
    coords: { x: 78, y: 54 },
    widthPx: 30,
    depthPx: 22,
    heightPx: 22,
    activityDurationMin: 5,
    peopleInQueue: 9,
    throughputPerMin: 2.5,
    passPrefix: 'BAR',
  },
  {
    id: 'sunset-oasis-lounge',
    name: 'Sunset Oasis Lounge',
    tagline: 'Cold brew, mocktails & beanbags la umbră',
    category: 'drinks',
    coords: { x: 26, y: 78 },
    widthPx: 34,
    depthPx: 24,
    heightPx: 18,
    activityDurationMin: 15,
    peopleInQueue: 4,
    throughputPerMin: 1.0,
    passPrefix: 'OAS',
  },

  // Merch (2)
  {
    id: 'nibiru-official-drop-store',
    name: 'NIBIRU Official Drop Store',
    tagline: 'Hanorace, tricouri & drop-uri ediție limitată',
    category: 'merch',
    coords: { x: 50, y: 34 },
    widthPx: 36,
    depthPx: 26,
    heightPx: 26,
    activityDurationMin: 10,
    peopleInQueue: 22,
    throughputPerMin: 1.4,
    passPrefix: 'DRP',
  },
  {
    id: 'custom-airbrush-sneaker-bar',
    name: 'Custom Airbrush Sneaker Bar',
    tagline: 'Personalizare live cu aerograf pentru sneakerși',
    category: 'merch',
    coords: { x: 68, y: 82 },
    widthPx: 30,
    depthPx: 22,
    heightPx: 21,
    activityDurationMin: 14,
    peopleInQueue: 4,
    throughputPerMin: 0.5,
    passPrefix: 'SNK',
  },
];
