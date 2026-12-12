export type ZoneCategory = 'stage' | 'hub' | 'booth' | 'restaurant' | 'attraction';

export type VenueBookingMode = 'slot' | 'queue';

export interface GeoPoint {
  lng: number;
  lat: number;
}

export interface MapZone {
  id: string;
  name: string;
  shortName: string;
  category: ZoneCategory;
  description: string;
  coordinates: GeoPoint;
  /** Extruded 3D footprint polygon ([lng, lat][]) for MapLibre 3D rendering */
  footprint: [number, number][];
  /** Extrusion height in meters */
  heightMeters: number;
  /** Base elevation color hex */
  colorHex: string;
}

export interface VenueConfig {
  id: string;
  zoneId: string;
  name: string;
  category: 'booth' | 'restaurant' | 'attraction';
  sponsorName?: string;
  /** Paired venue family (e.g. 'sponsor-video-booth' pairs West & East) */
  pairGroup?: string;
  mode: VenueBookingMode;
  isOpen: boolean;
  maxGroupSize: number;
  /** Check-in closes N minutes before slot start (for slot mode) */
  cutoffMinutesBefore: number;
  /** Duration of activity or dining in minutes */
  durationMinutes: number;
  /** Live operator-controlled open seats right now (for queue/restaurant mode) */
  openSeats: number;
  totalSeats: number;
  /** Live operator-controlled physical walk-in queue wait in minutes */
  queueWaitMinutes: number;
  /** Number of physical walk-ins currently waiting at the entrance */
  waitingWalkIns: number;
}

export interface VenueSlot {
  id: string;
  venueId: string;
  startMinutes: number;
  endMinutes: number;
  capacity: number;
  /** Seats filled directly by physical walk-ins */
  walkInCount: number;
}

export interface StageShow {
  id: string;
  stageZoneId: string;
  artist: string;
  title: string;
  startMinutes: number;
  endMinutes: number;
  delayMinutes: number;
}

export interface FanGroup {
  id: string;
  name: string;
  leaderName: string;
  size: number;
  currentZoneId: string;
  /** Earliest minute the group leaves their current stage/location */
  freeFromMinutes: number;
  /** If tied to finishing a current stage show, tracks that show ID so stage delays propagate */
  stayUntilShowId?: string;
  nextShowId?: string;
  /** Desired arrival buffer before nextShow.startMinutes */
  arrivalBufferMinutes: number;
  /** Whether the group welcomes moving to an earlier/paired slot */
  flexibleForEarlierMove: boolean;
  preferredCategory: 'all' | 'booth' | 'restaurant' | 'attraction';
}

export type BookingSource = 'initial' | 'direct' | 'standby-direct' | 'voluntary-swap';

export type BookingStatus = 'active' | 'cancelled' | 'checked-in';

export interface Booking {
  id: string;
  passCode: string;
  groupId: string;
  venueId: string;
  /** Defined for slot-based venues; undefined for instant queue/table reservations */
  slotId?: string;
  partySize: number;
  startMinutes: number;
  endMinutes: number;
  cutoffMinutes: number;
  status: BookingStatus;
  source: BookingSource;
  createdAtMinutes: number;
  checkedInAtMinutes?: number;
  verifiedPresentCount?: number;
}

export interface StandbyRequest {
  id: string;
  groupId: string;
  /** Optional specific venue or pairGroup; if omitted, matches preferredCategory */
  targetVenueId?: string;
  pairGroup?: string;
  preferredCategory: 'all' | 'booth' | 'restaurant' | 'attraction';
  partySize: number;
  createdAtMinutes: number;
  status: 'waiting' | 'offered' | 'fulfilled' | 'cancelled';
}

export type SwapOfferKind = 'direct-standby' | 'two-group-swap';

export type SwapOfferStatus =
  | 'pending'
  | 'completed'
  | 'declined'
  | 'expired'
  | 'withdrawn-schedule-conflict';

export interface SwapOffer {
  id: string;
  kind: SwapOfferKind;
  status: SwapOfferStatus;
  createdAtMinutes: number;
  expiresAtMinutes: number;
  /** Opened slot or venue receiving the move */
  openedVenueId: string;
  openedSlotId?: string;
  /** Present when an existing flexible booking moves earlier to free its slot */
  moverGroupId?: string;
  moverBookingId?: string;
  moverAccepted: boolean;
  /** Freed slot/venue offered to the waiting standby group */
  standbyRequestId: string;
  standbyGroupId: string;
  targetVenueId: string;
  targetSlotId?: string;
  standbyAccepted: boolean;
  /** Human-readable explanation of benefits & safety margins */
  moverSummary?: string;
  standbySummary: string;
  /** Populated if automatically withdrawn or declined */
  resolutionReason?: string;
}

export interface CheckInAttempt {
  id: string;
  passCode: string;
  bookingId?: string;
  venueId: string;
  timestampMinutes: number;
  bookedCount: number;
  presentCount: number;
  accepted: boolean;
  duplicate: boolean;
  note: string;
}

export interface AuditLogEntry {
  id: string;
  timestampMinutes: number;
  kind:
    | 'info'
    | 'booking'
    | 'cancellation'
    | 'walk-in'
    | 'offer-created'
    | 'offer-accepted'
    | 'offer-withdrawn'
    | 'swap-committed'
    | 'checkin'
    | 'schedule-change'
    | 'telemetry-change';
  title: string;
  detail: string;
}

export interface FestivalState {
  scenarioName: string;
  clockMinutes: number;
  zones: MapZone[];
  venues: VenueConfig[];
  slots: VenueSlot[];
  shows: StageShow[];
  groups: FanGroup[];
  bookings: Booking[];
  standbyRequests: StandbyRequest[];
  offers: SwapOffer[];
  checkIns: CheckInAttempt[];
  auditLog: AuditLogEntry[];
}

export interface EvaluatedOption {
  id: string;
  venueId: string;
  venueName: string;
  category: VenueConfig['category'];
  mode: VenueBookingMode;
  slotId?: string;
  /** Overall compatibility classification */
  availability: 'bookable-now' | 'timing-fits-but-full' | 'incompatible';
  departureMinutes: number;
  walkToVenueMinutes: number;
  arrivalAtVenueMinutes: number;
  queueWaitMinutes: number;
  activityStartMinutes: number;
  activityEndMinutes: number;
  cutoffMinutes: number;
  walkToNextStageMinutes: number;
  arrivalAtNextStageMinutes?: number;
  targetNextStageMinutes?: number;
  /** Positive = minutes ahead of target; negative = minutes late */
  marginMinutes?: number;
  remainingCapacity: number;
  totalCapacity: number;
  reasons: string[];
  summaryLine: string;
  score: number;
}

export interface ParsedItineraryIntent {
  groupSize?: number;
  currentZoneId?: string;
  stayUntilShowEnd?: boolean;
  freeFromMinutes?: number;
  nextShowId?: string;
  arrivalBufferMinutes?: number;
  preferredCategory?: 'all' | 'booth' | 'restaurant' | 'attraction';
  specificVenueId?: string;
  flexibleForEarlierMove?: boolean;
  confidence: 'ai' | 'fallback';
  extractedSummary: string;
}
