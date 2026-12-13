import type { ArtistSet, FestivalStage } from '../../data/mockLineup.js';
import type {
  FestivalZoneId,
  LiveVenue,
  VenuePatchPayload,
} from '../../data/mockVenues.js';

export type FestivalClockMode = 'FESTIVAL_ANCHOR' | 'WALL_CLOCK';

export interface FestivalClockState {
  mode: FestivalClockMode;
  /** Chronological festival minutes (16:00 = 960, 19:05 = 1145, 00:00 = 1440, 03:00 = 1620) */
  anchorFestivalMinutes: number;
  anchorWallMs: number;
}

export interface FestivalOpsConfig {
  /** When true, unclaimed AMBIENT_SIMULATED crews auto-respond to positive-utility swap offers after ~4.5s */
  ambientAutoResponse: boolean;
  /** Populated on snapshot read to indicate whether GEMINI_API_KEY is currently configured */
  geminiConfigured?: boolean;
}

export interface StageSetOverride {
  /** Keyed as `stage:${FestivalStage}` or `set:${ArtistSet.id}` */
  key: string;
  kind: 'STAGE_DELAY' | 'SET_TIME';
  stage?: FestivalStage;
  setId?: string;
  /** Shift in minutes applied to all sets on a stage (e.g. +15) */
  delayMinutes?: number;
  /** Explicit overridden start/end minutes for a specific set (e.g. moving TRAVIS WAVE to 20:15) */
  startMinutes?: number;
  endMinutes?: number;
  noteRo?: string;
  updatedAtMs: number;
}

export interface EffectiveArtistSet extends ArtistSet {
  baseStartMinutes: number;
  baseEndMinutes: number;
  appliedDelayMinutes: number;
  isOverridden: boolean;
  overrideNoteRo: string | null;
}

export type SessionSlotStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export interface SessionSlot {
  id: string;
  venueId: string;
  venueName: string;
  equivalenceGroup: string;
  startMin: number;
  endMin: number;
  /** Hard check-in cutoff = startMin - 3 */
  checkInCutoffMin: number;
  startHHMM: string;
  endHHMM: string;
  cutoffHHMM: string;
  capacity: number;
  /** Seats consumed directly by physical walk-ins at the door */
  walkInSpotsTaken: number;
  status: SessionSlotStatus;
}

export type CrewFlexibility =
  | 'EARLIER_PREFERRED'
  | 'ANY_SAFE_SLOT'
  | 'STRICT';

export type CrewControlMode = 'HUMAN_CLAIMED' | 'AMBIENT_SIMULATED';

export interface CrewProfile {
  id: string;
  /** Unique 6-char shareable code formatted as NIB-XX */
  joinCode: string;
  name: string;
  groupSize: number;
  originAnchorId: FestivalZoneId;
  /** If staying until a specific artist set finishes, effective departure tracks that set's live endMinutes */
  boundOriginSetId: string | null;
  manualAvailableFromMin: number | null;
  mustSeeSetIds: string[];
  targetNextSetId: string | null;
  bufferMinutes: number;
  flexibility: CrewFlexibility;
  chainedFlowVenueIds: string[];
  controlMode: CrewControlMode;
  lastHeartbeatMs: number;
  geminiInteractionId: string | null;
}

export type BookingPassStatus =
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'CANCELLED'
  | 'SUPERSEDED_BY_SWAP';

export type BookingPassSource =
  | 'DIRECT_BOOKING'
  | 'DIRECT_STANDBY'
  | 'DYNAMIC_SWAP'
  | 'SEEDED';

export interface BookingPass {
  id: string;
  passCode: string;
  sessionId: string;
  venueId: string;
  venueName: string;
  crewId: string;
  partySize: number;
  status: BookingPassStatus;
  source: BookingPassSource;
  createdAtMin: number;
  createdAtMs: number;
  /** Non-null while protected inside an uncommitted SwapEscrow */
  escrowLockId: string | null;
  /** Live warning if a stage delay or concert time shift endangers this booking */
  scheduleWarningRo: string | null;
  replacedByPassCode: string | null;
}

export interface FlowQueueStop {
  venueId: string;
  venueName: string;
  status: 'EN_ROUTE' | 'CHECKED_IN';
  verifiedArrivedCount: number | null;
  checkedInAtMs: number | null;
}

export interface FlowQueuePass {
  id: string;
  passCode: string;
  crewId: string;
  partySize: number;
  originAnchorId: FestivalZoneId;
  nextStage: FestivalStage | null;
  targetArrivalMin: number | null;
  usableBudgetMinutes: number | null;
  stops: FlowQueueStop[];
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'REROUTED';
  replacedByPassCode: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export type StandbyStatus =
  | 'WAITING'
  | 'OFFER_PENDING'
  | 'FULFILLED'
  | 'EXPIRED'
  | 'CANCELLED';

export interface StandbyRequest {
  id: string;
  crewId: string;
  partySize: number;
  equivalenceGroup: string;
  /** Empty = any venue in equivalenceGroup is acceptable */
  acceptableVenueIds: string[];
  earliestStartMin: number;
  latestEndMin: number;
  status: StandbyStatus;
  createdAtMs: number;
  lastDiagnosticReason: string;
}

export type SwapHopRole = 'RELOCATING_BOOKING' | 'STANDBY_INCOMING';
export type SwapConsent = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export interface SwapHop {
  crewId: string;
  crewName: string;
  role: SwapHopRole;
  fromBookingId: string | null;
  fromSessionId: string | null;
  fromSessionLabel: string | null;
  toSessionId: string;
  toVenueId: string;
  toVenueName: string;
  toSessionStartHHMM: string;
  toSessionEndHHMM: string;
  partySize: number;
  utilityDeltaScore: number;
  walkMinutesToVenue: number;
  arrivalMinAtVenue: number;
  cutoffMarginMin: number;
  arrivalMinAtNextStage: number | null;
  concertMarginMin: number | null;
  nextStageName: FestivalStage | null;
  consent: SwapConsent;
  respondedAtMs: number | null;
  ambientRespondAfterMs: number | null;
}

export type SwapEscrowStatus =
  | 'PENDING'
  | 'COMMITTED'
  | 'DECLINED'
  | 'EXPIRED'
  | 'INVALIDATED_BY_SCHEDULE'
  | 'WITHDRAWN_BY_WALKIN';

export interface SwapEscrow {
  id: string;
  equivalenceGroup: string;
  kind: 'DIRECT_STANDBY' | 'AUGMENTING_SWAP';
  status: SwapEscrowStatus;
  statusReasonRo: string | null;
  createdAtMs: number;
  expiresAtMs: number;
  hops: SwapHop[];
  standbyRequestIds: string[];
  /** Number of relocating booking hops (0 for DIRECT_STANDBY, 1..3 for AUGMENTING_SWAP) */
  relocatingHopCount: number;
  recoveredSeats: number;
  traceId: string;
  committedBookingIds: string[];
  chainSignature: string;
}

export interface VerifiedCheckIn {
  id: string;
  targetKind: 'SESSION_BOOKING' | 'FLOW_QUEUE';
  bookingId: string | null;
  flowPassId: string | null;
  passCode: string;
  sessionId: string | null;
  venueId: string;
  venueName: string;
  crewId: string;
  /** Booked party size recorded separately from actual arrived count */
  bookedPartySize: number;
  /** Actual verified physical attendees (1..bookedPartySize) */
  verifiedArrivedCount: number;
  checkedInAtMin: number;
  checkedInAtMs: number;
  source: BookingPassSource | 'FLOW_QUEUE';
}

export type PrunedFailureCode =
  | 'CUTOFF_MISSED'
  | 'CONCERT_CONFLICT'
  | 'CAPACITY'
  | 'NEGATIVE_UTILITY'
  | 'STRICT_LOCKED';

export interface SolverPrunedCandidate {
  crewId: string;
  crewName: string;
  targetSessionId: string;
  targetSessionLabel: string;
  failureCode: PrunedFailureCode;
  deficitMinutes: number;
  detailRo: string;
}

export interface SolverDecisionTrace {
  id: string;
  createdAtMs: number;
  trigger: string;
  festivalTimeMin: number;
  festivalTimeHHMM: string;
  openSessionId: string | null;
  openSessionLabel: string | null;
  equivalenceGroup: string | null;
  walkInSeatsConsumed: number;
  tier0DirectMatches: Array<{
    crewId: string;
    crewName: string;
    sessionId: string;
    sessionLabel: string;
    partySize: number;
  }>;
  evaluatedEdgesCount: number;
  prunedCandidates: SolverPrunedCandidate[];
  selectedChain: {
    escrowId: string;
    hopCount: number;
    totalUtility: number;
    recoveredSeats: number;
    summaryRo: string;
  } | null;
  /** Strictly 0 when walk-ins fill openings directly */
  netSeatsRecovered: number;
  noteRo: string;
}

export interface FestivalKpiSummary {
  totalBookedSeats: number;
  verifiedArrivedHeadcount: number;
  walkInDirectSeats: number;
  /** Seats recovered strictly via >= 1-hop dynamic swap redistribution */
  recoveredByDynamicSwapSeats: number;
  directStandbyMatchedSeats: number;
  duplicateScansBlocked: number;
}

export interface FestivalStateSnapshot {
  version: number;
  serverNowMs: number;
  effectiveClockMin: number;
  effectiveClockHHMM: string;
  clock: FestivalClockState;
  opsConfig: FestivalOpsConfig;
  stageOverrides: Record<string, StageSetOverride>;
  effectiveLineup: EffectiveArtistSet[];
  venues: LiveVenue[];
  sessions: Record<string, SessionSlot>;
  crews: Record<string, CrewProfile>;
  bookings: Record<string, BookingPass>;
  flowPasses: Record<string, FlowQueuePass>;
  standbyRequests: Record<string, StandbyRequest>;
  swapEscrows: Record<string, SwapEscrow>;
  checkIns: Record<string, VerifiedCheckIn>;
  issuedPassCodes: string[];
  issuedJoinCodes: string[];
  declinedChainSignatures: string[];
  duplicateScansBlockedCount: number;
  solverTraces: SolverDecisionTrace[];
  kpiSummary: FestivalKpiSummary;
}

export type FestivalCommand =
  | {
      type: 'UPSERT_CREW';
      crewId?: string;
      name?: string;
      groupSize?: number;
      originAnchorId?: FestivalZoneId;
      boundOriginSetId?: string | null;
      manualAvailableFromMin?: number | null;
      mustSeeSetIds?: string[];
      targetNextSetId?: string | null;
      bufferMinutes?: number;
      flexibility?: CrewFlexibility;
      chainedFlowVenueIds?: string[];
      claimHuman?: boolean;
      geminiInteractionId?: string | null;
    }
  | {
      type: 'JOIN_CREW_BY_CODE';
      joinCode: string;
    }
  | {
      type: 'CLAIM_CREW';
      crewId: string;
    }
  | {
      type: 'HEARTBEAT_CREW';
      crewId: string;
    }
  | {
      type: 'BOOK_SESSION';
      crewId: string;
      sessionId: string;
    }
  | {
      type: 'CANCEL_BOOKING';
      bookingId: string;
      actorCrewId?: string;
      asStaff?: boolean;
    }
  | {
      type: 'CREATE_STANDBY';
      crewId: string;
      equivalenceGroup: string;
      acceptableVenueIds?: string[];
      earliestStartMin?: number;
      latestEndMin?: number;
    }
  | {
      type: 'CANCEL_STANDBY';
      standbyRequestId: string;
      actorCrewId?: string;
    }
  | {
      type: 'RESPOND_ESCROW';
      escrowId: string;
      crewId: string;
      decision: 'ACCEPT' | 'DECLINE';
    }
  | {
      type: 'SET_CHAINED_FLOW_STOPS';
      crewId: string;
      chainedFlowVenueIds: string[];
    }
  | {
      type: 'CREATE_FLOW_PASS';
      crewId: string;
      stopVenueIds: string[];
      originAnchorId?: FestivalZoneId;
      nextStage?: FestivalStage | null;
      targetArrivalMin?: number | null;
      usableBudgetMinutes?: number | null;
    }
  | {
      type: 'CANCEL_FLOW_PASS';
      flowPassId: string;
      actorCrewId?: string;
    }
  | {
      type: 'REROUTE_FLOW_PASS';
      flowPassId: string;
      actorCrewId?: string;
      oldVenueId: string;
      newVenueId: string;
    }
  | {
      type: 'PATCH_VENUE';
      venueId: string;
      patch: VenuePatchPayload;
    }
  | {
      type: 'ADD_WALK_INS';
      sessionId: string;
      partySize: number;
    }
  | {
      type: 'VERIFY_CHECK_IN';
      passCode: string;
      verifiedArrivedCount: number;
      venueId?: string;
    }
  | {
      type: 'SET_CLOCK';
      mode?: FestivalClockMode;
      setFestivalMinutes?: number;
      deltaMinutes?: number;
    }
  | {
      type: 'SET_STAGE_OVERRIDE';
      kind: 'STAGE_DELAY' | 'SET_TIME' | 'CLEAR_ALL' | 'CLEAR_ONE';
      key?: string;
      stage?: FestivalStage;
      setId?: string;
      delayMinutes?: number;
      startMinutes?: number;
      endMinutes?: number;
      noteRo?: string;
    }
  | {
      type: 'SET_AMBIENT_AUTO_RESPONSE';
      enabled: boolean;
    }
  | {
      type: 'RESET_LIVE_FESTIVAL';
    }
  | {
      type: 'RESET_COLD_START';
    };

export interface FestivalCommandSuccess {
  ok: true;
  status: number;
  mutated: boolean;
  messageRo: string;
  snapshot: FestivalStateSnapshot;
  crew?: CrewProfile;
  booking?: BookingPass;
  flowPass?: FlowQueuePass;
  standbyRequest?: StandbyRequest;
  escrow?: SwapEscrow;
  checkIn?: VerifiedCheckIn;
}

export interface FestivalCommandFailure {
  ok: false;
  status: number;
  mutated: boolean;
  error: string;
  snapshot: FestivalStateSnapshot;
}

export type FestivalCommandResult =
  | FestivalCommandSuccess
  | FestivalCommandFailure;
