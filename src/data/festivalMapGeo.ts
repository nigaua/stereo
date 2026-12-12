import type {
  Booking,
  FanGroup,
  FestivalState,
  GeoPoint,
  MapZone,
  StageShow,
  VenueConfig,
  VenueSlot,
} from '@/types/festival';

/**
 * Coastal Resort Footprint (Costinesti - Tuzla coastline, 43.9635 N, 28.6452 E).
 * Structured cleanly so reverse-engineered polygons/coordinates from nibiru.net/map
 * can drop straight into `SOLARIA_ZONES` and `WALKWAY_PATHS`.
 */
export const MAP_CENTER: GeoPoint = {
  lng: 28.6452,
  lat: 43.9638,
};

function rectPolygon(
  centerLng: number,
  centerLat: number,
  halfWidthDeg: number,
  halfHeightDeg: number,
): [number, number][] {
  return [
    [centerLng - halfWidthDeg, centerLat - halfHeightDeg],
    [centerLng + halfWidthDeg, centerLat - halfHeightDeg],
    [centerLng + halfWidthDeg, centerLat + halfHeightDeg],
    [centerLng - halfWidthDeg, centerLat + halfHeightDeg],
    [centerLng - halfWidthDeg, centerLat - halfHeightDeg],
  ];
}

export const SOLARIA_ZONES: MapZone[] = [
  {
    id: 'nebula-arena',
    name: 'Nebula Arena (Main Stage)',
    shortName: 'Main Stage',
    category: 'stage',
    description: 'Open-air coastal main arena for headline evening concerts.',
    coordinates: { lng: 28.6484, lat: 43.9657 },
    footprint: rectPolygon(28.6484, 43.9657, 0.00085, 0.00062),
    heightMeters: 26,
    colorHex: '#14161A',
  },
  {
    id: 'solaris-side',
    name: 'Solaris Promenade (Side Stage)',
    shortName: 'Side Stage',
    category: 'stage',
    description: 'Seaside promenade live stage with sunset and late-evening sets.',
    coordinates: { lng: 28.6419, lat: 43.9622 },
    footprint: rectPolygon(28.6419, 43.9622, 0.00055, 0.00044),
    heightMeters: 16,
    colorHex: '#1E293B',
  },
  {
    id: 'coast-brewhouse',
    name: 'Coast Brewhouse Stage',
    shortName: 'Brewhouse',
    category: 'stage',
    description: 'High-energy open beer hall and acoustic/live band stage.',
    coordinates: { lng: 28.6428, lat: 43.9656 },
    footprint: rectPolygon(28.6428, 43.9656, 0.0005, 0.00038),
    heightMeters: 13,
    colorHex: '#334155',
  },
  {
    id: 'central-plaza',
    name: 'Central Promenade Plaza',
    shortName: 'Plaza',
    category: 'hub',
    description: 'Main pedestrian Spine connecting stages, booths, and food terraces.',
    coordinates: { lng: 28.645, lat: 43.9639 },
    footprint: rectPolygon(28.645, 43.9639, 0.00048, 0.00036),
    heightMeters: 3,
    colorHex: '#64748B',
  },
  {
    id: 'booth-west',
    name: 'Video Booth West',
    shortName: 'Booth West',
    category: 'booth',
    description: 'Sponsor music-video recording booth (up to 4 guests, 10-min session).',
    coordinates: { lng: 28.6439, lat: 43.9647 },
    footprint: rectPolygon(28.6439, 43.9647, 0.00028, 0.00024),
    heightMeters: 9,
    colorHex: '#2F5BD3',
  },
  {
    id: 'booth-east',
    name: 'Video Booth East',
    shortName: 'Booth East',
    category: 'booth',
    description: 'Identical paired sponsor video booth closer to Side Stage & Main Arena.',
    coordinates: { lng: 28.6448, lat: 43.9629 },
    footprint: rectPolygon(28.6448, 43.9629, 0.00028, 0.00024),
    heightMeters: 9,
    colorHex: '#2F5BD3',
  },
  {
    id: 'ember-burgers',
    name: 'Ember Craft Burgers',
    shortName: 'Ember Burgers',
    category: 'restaurant',
    description: 'Fast smash-burger grill & terrace on the main promenade.',
    coordinates: { lng: 28.6459, lat: 43.9636 },
    footprint: rectPolygon(28.6459, 43.9636, 0.00036, 0.00028),
    heightMeters: 7,
    colorHex: '#0F766E',
  },
  {
    id: 'marina-seafood',
    name: 'Marina Seafood Terrace',
    shortName: 'Marina Terrace',
    category: 'restaurant',
    description: 'Sit-down coastal grill & cocktails overlooking the Black Sea.',
    coordinates: { lng: 28.647, lat: 43.9624 },
    footprint: rectPolygon(28.647, 43.9624, 0.00044, 0.00032),
    heightMeters: 8,
    colorHex: '#0F766E',
  },
  {
    id: 'horizon-wheel',
    name: 'Horizon 40m Panoramic Wheel',
    shortName: 'Horizon Wheel',
    category: 'attraction',
    description: '40-meter seaside panoramic wheel with private 4-person cabins.',
    coordinates: { lng: 28.6465, lat: 43.9652 },
    footprint: rectPolygon(28.6465, 43.9652, 0.00032, 0.00032),
    heightMeters: 38,
    colorHex: '#4338CA',
  },
  {
    id: 'aura-dome',
    name: 'AURA Immersive Dome',
    shortName: 'AURA Dome',
    category: 'attraction',
    description: '360-degree audiovisual projection dome (15-min scheduled shows).',
    coordinates: { lng: 28.6435, lat: 43.9634 },
    footprint: rectPolygon(28.6435, 43.9634, 0.00036, 0.00034),
    heightMeters: 15,
    colorHex: '#4338CA',
  },
];

/** Pedestrian promenade corridors rendered on the 3D map */
export const WALKWAY_PATHS: [number, number][][] = [
  [
    [28.6419, 43.9622],
    [28.6435, 43.9634],
    [28.645, 43.9639],
    [28.6465, 43.9652],
    [28.6484, 43.9657],
  ],
  [
    [28.6419, 43.9622],
    [28.6448, 43.9629],
    [28.6459, 43.9636],
    [28.6484, 43.9657],
  ],
  [
    [28.6428, 43.9656],
    [28.6439, 43.9647],
    [28.645, 43.9639],
    [28.647, 43.9624],
  ],
];

/**
 * Calibrated festival crowd walking minutes between key zones.
 * Preserves the exact walking durations from the SetRoute pitch walkthrough
 * while falling back seamlessly to geographic distance for any custom/new venue.
 */
const CALIBRATED_WALK_MINUTES: Record<string, number> = {
  'solaris-side::booth-west': 8,
  'solaris-side::booth-east': 5,
  'solaris-side::central-plaza': 6,
  'solaris-side::nebula-arena': 12,
  'solaris-side::ember-burgers': 6,
  'solaris-side::marina-seafood': 7,
  'solaris-side::aura-dome': 3,
  'solaris-side::horizon-wheel': 9,
  'central-plaza::booth-west': 6,
  'central-plaza::booth-east': 5,
  'central-plaza::nebula-arena': 7,
  'central-plaza::ember-burgers': 3,
  'central-plaza::marina-seafood': 5,
  'central-plaza::horizon-wheel': 4,
  'central-plaza::aura-dome': 4,
  'booth-west::nebula-arena': 9,
  'booth-west::booth-east': 6,
  'booth-west::coast-brewhouse': 4,
  'booth-east::nebula-arena': 8,
  'ember-burgers::nebula-arena': 6,
  'marina-seafood::nebula-arena': 8,
  'horizon-wheel::nebula-arena': 4,
  'aura-dome::nebula-arena': 10,
  'coast-brewhouse::nebula-arena': 9,
  'coast-brewhouse::central-plaza': 5,
};

export function parseHHMM(value: string): number {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return 19 * 60;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  return hours * 60 + mins;
}

export function formatHHMM(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function getWalkMinutes(
  fromZoneId: string,
  toZoneId: string,
  zones: MapZone[] = SOLARIA_ZONES,
): number {
  if (fromZoneId === toZoneId) return 0;
  const directKey = `${fromZoneId}::${toZoneId}`;
  const reverseKey = `${toZoneId}::${fromZoneId}`;
  if (CALIBRATED_WALK_MINUTES[directKey] !== undefined) {
    return CALIBRATED_WALK_MINUTES[directKey];
  }
  if (CALIBRATED_WALK_MINUTES[reverseKey] !== undefined) {
    return CALIBRATED_WALK_MINUTES[reverseKey];
  }
  const fromZone = zones.find((z) => z.id === fromZoneId);
  const toZone = zones.find((z) => z.id === toZoneId);
  if (!fromZone || !toZone) return 7;
  const meters = haversineMeters(fromZone.coordinates, toZone.coordinates);
  // ~70m/min festival crowd walking pace, minimum 2 minutes between distinct zones
  return Math.max(2, Math.round(meters / 70));
}

/**
 * Primary preset: Full Solaria Coast Resort + the exact SetRoute 19:05 booth scenario ready out of the box!
 * Includes BOTH the paired Video Booths (West & East) AND live restaurants/attractions so judges can test either!
 */
export function createInitialFestivalState(
  preset: 'pitch-1905' | 'full-evening' = 'pitch-1905',
): FestivalState {
  const clockMinutes = parseHHMM('19:05');

  const shows: StageShow[] = [
    {
      id: 'show-side-sunset',
      stageZoneId: 'solaris-side',
      artist: 'Subcarpati Live Set',
      title: 'Promenade Sunset Session',
      startMinutes: parseHHMM('18:30'),
      endMinutes: parseHHMM('19:30'),
      delayMinutes: 0,
    },
    {
      id: 'show-main-headliner',
      stageZoneId: 'nebula-arena',
      artist: 'Headline Arena Show',
      title: 'Nebula Main Stage Live',
      startMinutes: parseHHMM('20:30'),
      endMinutes: parseHHMM('22:00'),
      delayMinutes: 0,
    },
    {
      id: 'show-brewhouse-late',
      stageZoneId: 'coast-brewhouse',
      artist: 'Balkan Brass Collective',
      title: 'Brewhouse Night Session',
      startMinutes: parseHHMM('21:00'),
      endMinutes: parseHHMM('22:15'),
      delayMinutes: 0,
    },
  ];

  const venues: VenueConfig[] = [
    {
      id: 'venue-booth-west',
      zoneId: 'booth-west',
      name: 'Video Booth West',
      category: 'booth',
      sponsorName: 'STEREO Studio',
      pairGroup: 'stereo-video-booth',
      mode: 'slot',
      isOpen: true,
      maxGroupSize: 4,
      cutoffMinutesBefore: 3,
      durationMinutes: 10,
      openSeats: 0,
      totalSeats: 4,
      queueWaitMinutes: 0,
      waitingWalkIns: 0,
    },
    {
      id: 'venue-booth-east',
      zoneId: 'booth-east',
      name: 'Video Booth East',
      category: 'booth',
      sponsorName: 'STEREO Studio',
      pairGroup: 'stereo-video-booth',
      mode: 'slot',
      isOpen: true,
      maxGroupSize: 4,
      cutoffMinutesBefore: 3,
      durationMinutes: 10,
      openSeats: 0,
      totalSeats: 4,
      queueWaitMinutes: 0,
      waitingWalkIns: 0,
    },
    {
      id: 'venue-ember-burgers',
      zoneId: 'ember-burgers',
      name: 'Ember Craft Burgers',
      category: 'restaurant',
      mode: 'queue',
      isOpen: true,
      maxGroupSize: 6,
      cutoffMinutesBefore: 0,
      durationMinutes: 20,
      openSeats: preset === 'pitch-1905' ? 6 : 8,
      totalSeats: 24,
      queueWaitMinutes: preset === 'pitch-1905' ? 12 : 6,
      waitingWalkIns: 3,
    },
    {
      id: 'venue-marina-seafood',
      zoneId: 'marina-seafood',
      name: 'Marina Seafood Terrace',
      category: 'restaurant',
      mode: 'queue',
      isOpen: true,
      maxGroupSize: 6,
      cutoffMinutesBefore: 0,
      durationMinutes: 35,
      openSeats: 2,
      totalSeats: 32,
      queueWaitMinutes: 18,
      waitingWalkIns: 6,
    },
    {
      id: 'venue-horizon-wheel',
      zoneId: 'horizon-wheel',
      name: 'Horizon 40m Wheel',
      category: 'attraction',
      mode: 'queue',
      isOpen: true,
      maxGroupSize: 4,
      cutoffMinutesBefore: 0,
      durationMinutes: 12,
      openSeats: 4,
      totalSeats: 16,
      queueWaitMinutes: 8,
      waitingWalkIns: 2,
    },
    {
      id: 'venue-aura-dome',
      zoneId: 'aura-dome',
      name: 'AURA Immersive Dome',
      category: 'attraction',
      mode: 'slot',
      isOpen: true,
      maxGroupSize: 6,
      cutoffMinutesBefore: 3,
      durationMinutes: 15,
      openSeats: 0,
      totalSeats: 6,
      queueWaitMinutes: 0,
      waitingWalkIns: 0,
    },
  ];

  const slots: VenueSlot[] = [
    {
      id: 'slot-west-1920',
      venueId: 'venue-booth-west',
      startMinutes: parseHHMM('19:20'),
      endMinutes: parseHHMM('19:30'),
      capacity: 4,
      walkInCount: 0,
    },
    {
      id: 'slot-east-1950',
      venueId: 'venue-booth-east',
      startMinutes: parseHHMM('19:50'),
      endMinutes: parseHHMM('20:00'),
      capacity: 4,
      walkInCount: 0,
    },
    ...(preset === 'full-evening'
      ? [
          {
            id: 'slot-west-1940',
            venueId: 'venue-booth-west',
            startMinutes: parseHHMM('19:40'),
            endMinutes: parseHHMM('19:50'),
            capacity: 4,
            walkInCount: 0,
          },
          {
            id: 'slot-east-1925',
            venueId: 'venue-booth-east',
            startMinutes: parseHHMM('19:25'),
            endMinutes: parseHHMM('19:35'),
            capacity: 4,
            walkInCount: 0,
          },
        ]
      : []),
    {
      id: 'slot-aura-1945',
      venueId: 'venue-aura-dome',
      startMinutes: parseHHMM('19:45'),
      endMinutes: parseHHMM('20:00'),
      capacity: 6,
      walkInCount: 2,
    },
  ];

  const groups: FanGroup[] = [
    {
      id: 'group-edi',
      name: "Edi's Group",
      leaderName: 'Edi',
      size: 4,
      currentZoneId: 'solaris-side',
      freeFromMinutes: parseHHMM('19:30'),
      stayUntilShowId: 'show-side-sunset',
      nextShowId: 'show-main-headliner',
      arrivalBufferMinutes: 15,
      flexibleForEarlierMove: true,
      preferredCategory: 'booth',
    },
    {
      id: 'group-andrew',
      name: "Andrew's Group",
      leaderName: 'Andrew',
      size: 4,
      currentZoneId: 'central-plaza',
      freeFromMinutes: parseHHMM('19:05'),
      nextShowId: 'show-main-headliner',
      arrivalBufferMinutes: 15,
      flexibleForEarlierMove: true,
      preferredCategory: 'booth',
    },
    {
      id: 'group-c',
      name: 'Group C',
      leaderName: 'Mara',
      size: 4,
      currentZoneId: 'coast-brewhouse',
      freeFromMinutes: parseHHMM('19:00'),
      nextShowId: 'show-brewhouse-late',
      arrivalBufferMinutes: 10,
      flexibleForEarlierMove: false,
      preferredCategory: 'booth',
    },
  ];

  const bookings: Booking[] = [
    {
      id: 'booking-group-c-west',
      passCode: 'SR-1920',
      groupId: 'group-c',
      venueId: 'venue-booth-west',
      slotId: 'slot-west-1920',
      partySize: 4,
      startMinutes: parseHHMM('19:20'),
      endMinutes: parseHHMM('19:30'),
      cutoffMinutes: parseHHMM('19:17'),
      status: 'active',
      source: 'initial',
      createdAtMinutes: parseHHMM('18:45'),
    },
    {
      id: 'booking-andrew-east',
      passCode: 'SR-1950',
      groupId: 'group-andrew',
      venueId: 'venue-booth-east',
      slotId: 'slot-east-1950',
      partySize: 4,
      startMinutes: parseHHMM('19:50'),
      endMinutes: parseHHMM('20:00'),
      cutoffMinutes: parseHHMM('19:47'),
      status: 'active',
      source: 'initial',
      createdAtMinutes: parseHHMM('18:50'),
    },
  ];

  return {
    scenarioName:
      preset === 'pitch-1905'
        ? 'Solaria Coast — 19:05 Two Booths & Live Venues'
        : 'Solaria Coast — Full Festival Evening',
    clockMinutes,
    zones: SOLARIA_ZONES,
    venues,
    slots,
    shows,
    groups,
    bookings,
    standbyRequests: [],
    offers: [],
    checkIns: [],
    auditLog: [
      {
        id: 'audit-init',
        timestampMinutes: clockMinutes,
        kind: 'info',
        title: 'Simulation ready at 19:05',
        detail:
          "West 19:20 booked by Group C (4/4) and East 19:50 booked by Andrew's Group (4/4). Restaurants & attractions reporting live queue telemetry.",
      },
    ],
  };
}
