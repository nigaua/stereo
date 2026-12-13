import type { FestivalStage } from '../data/mockLineup.js';
import {
  createColdStartVenues,
  DEFAULT_FESTIVAL_CLOCK_MINUTES,
  formatFestivalMinutes,
  getWalkMinutesBetweenCoords,
  getZoneAnchor,
  isValidFestivalZone,
  parseFestivalHHMMToMinutes,
  STAGE_ANCHORS,
  type ActiveRoute,
  type ActiveRouteStop,
  type FestivalZoneId,
  type LiveVenue,
  type LiveVenuesSnapshot,
  type SlotBooking,
  type SlotStandbyRequest,
  type SwapOffer,
  type VenuePatchPayload,
  type VenueTimeSlot,
} from '../data/mockVenues.js';
import {
  applyQueueJoin,
  applyQueueLeave,
  applyVenuePatch,
  clampGroupSize,
  clampInt,
} from './liveVenuesStore.js';

export const PASS_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PASS_CODE_LENGTH = 4;

export interface PassCodeRegistryEntry {
  passCode: string;
  kind: 'ROUTE' | 'SLOT_BOOKING';
  refId: string;
  status: 'ACTIVE' | 'REPLACED' | 'CANCELLED';
  replacedByPassCode: string | null;
  reasonRo: string | null;
}

export interface FestivalWorldState {
  version: number;
  festivalClockMinutes: number;
  venues: LiveVenue[];
  routes: ActiveRoute[];
  slotBookings: SlotBooking[];
  standbyRequests: SlotStandbyRequest[];
  swapOffers: SwapOffer[];
  issuedPassCodes: string[];
  passCodeRegistry: Record<string, PassCodeRegistryEntry>;
  declinedOfferSignatures: string[];
}

export type SnapshotScope =
  | { kind: 'public' }
  | { kind: 'staff' }
  | { kind: 'client'; clientId: string };

export interface EngineError {
  ok: false;
  status: number;
  error: string;
  stateMutated?: boolean;
}

export type EngineResult<T> = ({ ok: true } & T) | EngineError;

export interface SlotFeasibilityInput {
  groupSize: number;
  originZone: FestivalZoneId;
  availableFromMinutes: number;
  nextStage: FestivalStage | null;
  targetStageArrivalMinutes: number | null;
  festivalClockMinutes?: number;
}

export interface SlotFeasibilityResult {
  feasible: boolean;
  reasonRo: string | null;
  walkToVenueMinutes: number;
  departMinutes: number;
  arriveVenueMinutes: number;
  walkToNextStageMinutes: number;
  arriveNextStageMinutes: number | null;
  reserveMinutes: number | null;
}

function getRandomBytes(count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < count; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

export function safeGenerateId(prefix: string): string {
  const bytes = getRandomBytes(8);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}_${hex}`;
}

/**
 * Mints a strictly unique 4-char unambiguous pass code (e.g. K7M4, R9V2),
 * guaranteeing zero collisions against all previously issued codes.
 */
export function mintUniquePassCode(issuedPassCodes: string[]): string {
  const used = new Set(issuedPassCodes);
  const alphabetLen = PASS_CODE_ALPHABET.length;

  for (let attempt = 0; attempt < 5000; attempt++) {
    const bytes = getRandomBytes(PASS_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < PASS_CODE_LENGTH; i++) {
      code += PASS_CODE_ALPHABET[bytes[i] % alphabetLen];
    }
    if (!used.has(code)) {
      issuedPassCodes.push(code);
      return code;
    }
  }

  // Fallback to 5-char code if ever exhausted
  while (true) {
    const bytes = getRandomBytes(5);
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += PASS_CODE_ALPHABET[bytes[i] % alphabetLen];
    }
    if (!used.has(code)) {
      issuedPassCodes.push(code);
      return code;
    }
  }
}

export function createInitialWorldState(nowMs = Date.now()): FestivalWorldState {
  return {
    version: 1,
    festivalClockMinutes: DEFAULT_FESTIVAL_CLOCK_MINUTES,
    venues: createColdStartVenues(nowMs),
    routes: [],
    slotBookings: [],
    standbyRequests: [],
    swapOffers: [],
    issuedPassCodes: [],
    passCodeRegistry: {},
    declinedOfferSignatures: [],
  };
}

/**
 * Resets all venues and operational records back to strict Cold Start (0 live venues, 0 slots),
 * while preserving issuedPassCodes so no pass code ever repeats across sessions.
 */
export function resetWorldState(
  prev?: FestivalWorldState,
  nowMs = Date.now(),
): FestivalWorldState {
  return {
    version: (prev?.version ?? 0) + 1,
    festivalClockMinutes: DEFAULT_FESTIVAL_CLOCK_MINUTES,
    venues: createColdStartVenues(nowMs),
    routes: [],
    slotBookings: [],
    standbyRequests: [],
    swapOffers: [],
    issuedPassCodes: prev ? [...prev.issuedPassCodes] : [],
    passCodeRegistry: {},
    declinedOfferSignatures: [],
  };
}

/** Rehydrates persisted JSON world state safely (backwards-compatible with older schemas). */
export function normalizeWorldState(
  raw: unknown,
  nowMs = Date.now(),
): FestivalWorldState {
  const fresh = createInitialWorldState(nowMs);
  if (!raw || typeof raw !== 'object') return fresh;
  const obj = raw as Partial<FestivalWorldState>;

  const defaults = createColdStartVenues(nowMs);
  const rawVenueMap = new Map<string, Partial<LiveVenue>>();
  if (Array.isArray(obj.venues)) {
    for (const v of obj.venues) {
      if (v && typeof v.id === 'string') {
        rawVenueMap.set(v.id, v);
      }
    }
  }

  const venues = defaults.map((seed) => {
    const saved = rawVenueMap.get(seed.id);
    if (!saved) return seed;
    return {
      ...seed,
      ...saved,
      id: seed.id,
      coords: seed.coords,
      category: seed.category,
      name: seed.name,
      tagline: seed.tagline,
      passPrefix: seed.passPrefix,
      widthPx: seed.widthPx,
      depthPx: seed.depthPx,
      heightPx: seed.heightPx,
      slots: Array.isArray(saved.slots) ? saved.slots : [],
      kpis: saved.kpis
        ? {
            verifiedAttendance: Number(saved.kpis.verifiedAttendance) || 0,
            standbySwapRecovered: Number(saved.kpis.standbySwapRecovered) || 0,
            duplicateScansBlocked: Number(saved.kpis.duplicateScansBlocked) || 0,
          }
        : seed.kpis,
    };
  });

  return {
    version:
      typeof obj.version === 'number' && Number.isFinite(obj.version) && obj.version >= 1
        ? Math.floor(obj.version)
        : 1,
    festivalClockMinutes:
      typeof obj.festivalClockMinutes === 'number' &&
      obj.festivalClockMinutes >= 960 &&
      obj.festivalClockMinutes <= 1620
        ? Math.round(obj.festivalClockMinutes)
        : DEFAULT_FESTIVAL_CLOCK_MINUTES,
    venues,
    routes: Array.isArray(obj.routes) ? obj.routes : [],
    slotBookings: Array.isArray(obj.slotBookings) ? obj.slotBookings : [],
    standbyRequests: Array.isArray(obj.standbyRequests) ? obj.standbyRequests : [],
    swapOffers: Array.isArray(obj.swapOffers) ? obj.swapOffers : [],
    issuedPassCodes: Array.isArray(obj.issuedPassCodes) ? obj.issuedPassCodes : [],
    passCodeRegistry:
      obj.passCodeRegistry && typeof obj.passCodeRegistry === 'object'
        ? obj.passCodeRegistry
        : {},
    declinedOfferSignatures: Array.isArray(obj.declinedOfferSignatures)
      ? obj.declinedOfferSignatures
      : [],
  };
}

/**
 * Pure slot feasibility check strictly using chronological festival minutes (960..1620),
 * 3D map walking distances, 3-minute check-in cutoff, and concert arrival target.
 * NEVER uses new Date() system wall clock!
 */
export function evaluateSlotFeasibility(
  input: SlotFeasibilityInput,
  venue: Pick<LiveVenue, 'coords'>,
  slot: Pick<
    VenueTimeSlot,
    'capacity' | 'startMinutes' | 'endMinutes' | 'cutoffMinutes' | 'startHHMM' | 'endHHMM' | 'cutoffHHMM'
  >,
): SlotFeasibilityResult {
  const G = Math.max(1, Math.round(input.groupSize));
  const clock = input.festivalClockMinutes ?? DEFAULT_FESTIVAL_CLOCK_MINUTES;
  const originAnchor = getZoneAnchor(input.originZone);
  const walkToVenueMinutes = getWalkMinutesBetweenCoords(originAnchor.coords, venue.coords);
  const departMinutes = Math.max(clock, Math.round(input.availableFromMinutes));
  const arriveVenueMinutes = departMinutes + walkToVenueMinutes;

  const walkToNextStageMinutes = input.nextStage
    ? getWalkMinutesBetweenCoords(venue.coords, STAGE_ANCHORS[input.nextStage].coords)
    : 0;
  const arriveNextStageMinutes = input.nextStage
    ? slot.endMinutes + walkToNextStageMinutes
    : null;
  const reserveMinutes =
    input.nextStage &&
    input.targetStageArrivalMinutes !== null &&
    arriveNextStageMinutes !== null
      ? Math.round(input.targetStageArrivalMinutes) - arriveNextStageMinutes
      : null;

  if (G > slot.capacity) {
    return {
      feasible: false,
      reasonRo: `Capacitate depășită: slotul primește maxim ${slot.capacity} ${slot.capacity === 1 ? 'persoană' : 'persoane'} și nu despărțim grupul.`,
      walkToVenueMinutes,
      departMinutes,
      arriveVenueMinutes,
      walkToNextStageMinutes,
      arriveNextStageMinutes,
      reserveMinutes,
    };
  }

  if (arriveVenueMinutes > slot.cutoffMinutes) {
    return {
      feasible: false,
      reasonRo: `Plecați din ${originAnchor.shortLabel} la ${formatFestivalMinutes(departMinutes)} + ${walkToVenueMinutes}m mers = ajungeți la ${formatFestivalMinutes(arriveVenueMinutes)} (după check-in cutoff ${slot.cutoffHHMM}).`,
      walkToVenueMinutes,
      departMinutes,
      arriveVenueMinutes,
      walkToNextStageMinutes,
      arriveNextStageMinutes,
      reserveMinutes,
    };
  }

  if (
    input.nextStage &&
    input.targetStageArrivalMinutes !== null &&
    arriveNextStageMinutes !== null &&
    reserveMinutes !== null &&
    reserveMinutes < 0
  ) {
    return {
      feasible: false,
      reasonRo: `Terminați la ${slot.endHHMM} + ${walkToNextStageMinutes}m mers = ajungeți la ${input.nextStage} la ${formatFestivalMinutes(arriveNextStageMinutes)}, cu +${Math.abs(reserveMinutes)}m după ținta de ${formatFestivalMinutes(input.targetStageArrivalMinutes)}.`,
      walkToVenueMinutes,
      departMinutes,
      arriveVenueMinutes,
      walkToNextStageMinutes,
      arriveNextStageMinutes,
      reserveMinutes,
    };
  }

  return {
    feasible: true,
    reasonRo: null,
    walkToVenueMinutes,
    departMinutes,
    arriveVenueMinutes,
    walkToNextStageMinutes,
    arriveNextStageMinutes,
    reserveMinutes,
  };
}

function getActiveSlotBooking(
  state: FestivalWorldState,
  slotId: string,
): SlotBooking | undefined {
  return state.slotBookings.find(
    (b) => b.slotId === slotId && (b.status === 'ACTIVE' || b.status === 'CHECKED_IN'),
  );
}

function findPendingOfferForOpenSlot(
  state: FestivalWorldState,
  slotId: string,
): SwapOffer | undefined {
  return state.swapOffers.find(
    (o) => o.status === 'PENDING' && o.openSlotId === slotId,
  );
}

function findPendingOfferForFlexBooking(
  state: FestivalWorldState,
  bookingId: string,
): SwapOffer | undefined {
  return state.swapOffers.find(
    (o) => o.status === 'PENDING' && o.flexBookingId === bookingId,
  );
}

function withdrawPendingOffersForSlot(
  state: FestivalWorldState,
  slotId: string,
  reasonRo: string,
  nowMs: number,
): void {
  for (const offer of state.swapOffers) {
    if (offer.status === 'PENDING' && offer.openSlotId === slotId) {
      offer.status = 'WITHDRAWN';
      offer.reasonRo = reasonRo;
      offer.updatedAtMs = nowMs;
      const req = state.standbyRequests.find((r) => r.id === offer.standbyRequestId);
      if (req && req.status === 'OFFERED') {
        req.status = 'WAITING';
        req.updatedAtMs = nowMs;
      }
    }
  }
}

function withdrawPendingOffersForBooking(
  state: FestivalWorldState,
  bookingId: string,
  reasonRo: string,
  nowMs: number,
): void {
  for (const offer of state.swapOffers) {
    if (offer.status === 'PENDING' && offer.flexBookingId === bookingId) {
      offer.status = 'WITHDRAWN';
      offer.reasonRo = reasonRo;
      offer.updatedAtMs = nowMs;
      const req = state.standbyRequests.find((r) => r.id === offer.standbyRequestId);
      if (req && req.status === 'OFFERED') {
        req.status = 'WAITING';
        req.updatedAtMs = nowMs;
      }
    }
  }
}

/**
 * Automatic Redistribution & Organic 1-Hop Dual-Consent Swap Engine.
 * Runs deterministically whenever a slot opens, a standby request arrives,
 * or an existing booked client turns ON openToEarlier / updates currentZone.
 */
export function runSlotRedistributionInState(
  state: FestivalWorldState,
  venueId: string,
  nowMs = Date.now(),
): SwapOffer[] {
  const venue = state.venues.find((v) => v.id === venueId);
  if (!venue || !venue.isLive || venue.serviceMode !== 'TIME_SLOTS') {
    return [];
  }

  const createdOffers: SwapOffer[] = [];
  const declinedSet = new Set(state.declinedOfferSignatures);

  const sortedSlots = [...venue.slots].sort((a, b) => a.startMinutes - b.startMinutes);

  for (const openSlot of sortedSlots) {
    if (getActiveSlotBooking(state, openSlot.id)) continue;
    if (findPendingOfferForOpenSlot(state, openSlot.id)) continue;

    // Waiting FIFO standby requests for this venue not already engaged in a PENDING offer
    const waitingStandby = state.standbyRequests
      .filter((r) => r.venueId === venueId && r.status === 'WAITING')
      .sort((a, b) => a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id));

    if (waitingStandby.length === 0) break;

    // Priority 1 — Direct FIFO Standby Match on S_open
    let matchedDirect = false;
    for (const req of waitingStandby) {
      const sig = `DIRECT:${openSlot.id}:${req.id}`;
      if (declinedSet.has(sig)) continue;

      const evalOpen = evaluateSlotFeasibility(
        {
          groupSize: req.groupSize,
          originZone: req.originZone,
          availableFromMinutes: req.availableFromMinutes,
          nextStage: req.nextStage,
          targetStageArrivalMinutes: req.targetStageArrivalMinutes,
          festivalClockMinutes: state.festivalClockMinutes,
        },
        venue,
        openSlot,
      );

      if (evalOpen.feasible) {
        const offer: SwapOffer = {
          id: safeGenerateId('off'),
          kind: 'DIRECT_STANDBY',
          venueId: venue.id,
          venueName: venue.name,
          openSlotId: openSlot.id,
          openSlotStartHHMM: openSlot.startHHMM,
          openSlotEndHHMM: openSlot.endHHMM,
          laterSlotId: null,
          laterSlotStartHHMM: null,
          laterSlotEndHHMM: null,
          flexBookingId: null,
          flexClientId: null,
          flexOldPassCode: null,
          flexGroupSize: null,
          flexAccepted: true,
          standbyRequestId: req.id,
          standbyClientId: req.clientId,
          standbyGroupSize: req.groupSize,
          standbyNextStage: req.nextStage,
          standbyReserveMinutes: evalOpen.reserveMinutes,
          standbyAccepted: false,
          status: 'PENDING',
          reasonRo: null,
          committedFlexPassCode: null,
          committedStandbyPassCode: null,
          createdAtMs: nowMs,
          updatedAtMs: nowMs,
        };
        state.swapOffers.push(offer);
        req.status = 'OFFERED';
        req.updatedAtMs = nowMs;
        createdOffers.push(offer);
        matchedDirect = true;
        break;
      }
    }

    if (matchedDirect) continue;

    // Priority 2 — Organic 1-Hop Voluntary Swap across TWO real distinct clients
    const flexCandidates = state.slotBookings
      .filter(
        (b) =>
          b.venueId === venueId &&
          b.status === 'ACTIVE' &&
          b.clientId !== null &&
          b.openToEarlier &&
          b.startMinutes > openSlot.startMinutes &&
          !findPendingOfferForFlexBooking(state, b.id),
      )
      .sort((a, b) => a.startMinutes - b.startMinutes || a.createdAtMs - b.createdAtMs);

    let matchedSwap = false;
    for (const flexBooking of flexCandidates) {
      const laterSlot = venue.slots.find((s) => s.id === flexBooking.slotId);
      if (!laterSlot) continue;

      const evalFlexForOpen = evaluateSlotFeasibility(
        {
          groupSize: flexBooking.groupSize,
          originZone: flexBooking.currentZone,
          availableFromMinutes: flexBooking.availableFromMinutes,
          nextStage: flexBooking.nextStage,
          targetStageArrivalMinutes: flexBooking.targetStageArrivalMinutes,
          festivalClockMinutes: state.festivalClockMinutes,
        },
        venue,
        openSlot,
      );
      if (!evalFlexForOpen.feasible) continue;

      for (const req of waitingStandby) {
        if (req.clientId === flexBooking.clientId) continue;
        const sig = `SWAP:${openSlot.id}:${flexBooking.id}:${req.id}`;
        if (declinedSet.has(sig)) continue;

        const evalWaitForLater = evaluateSlotFeasibility(
          {
            groupSize: req.groupSize,
            originZone: req.originZone,
            availableFromMinutes: req.availableFromMinutes,
            nextStage: req.nextStage,
            targetStageArrivalMinutes: req.targetStageArrivalMinutes,
            festivalClockMinutes: state.festivalClockMinutes,
          },
          venue,
          laterSlot,
        );

        if (evalWaitForLater.feasible) {
          const offer: SwapOffer = {
            id: safeGenerateId('swp'),
            kind: 'ONE_HOP_SWAP',
            venueId: venue.id,
            venueName: venue.name,
            openSlotId: openSlot.id,
            openSlotStartHHMM: openSlot.startHHMM,
            openSlotEndHHMM: openSlot.endHHMM,
            laterSlotId: laterSlot.id,
            laterSlotStartHHMM: laterSlot.startHHMM,
            laterSlotEndHHMM: laterSlot.endHHMM,
            flexBookingId: flexBooking.id,
            flexClientId: flexBooking.clientId,
            flexOldPassCode: flexBooking.passCode,
            flexGroupSize: flexBooking.groupSize,
            flexAccepted: false,
            standbyRequestId: req.id,
            standbyClientId: req.clientId,
            standbyGroupSize: req.groupSize,
            standbyNextStage: req.nextStage,
            standbyReserveMinutes: evalWaitForLater.reserveMinutes,
            standbyAccepted: false,
            status: 'PENDING',
            reasonRo: null,
            committedFlexPassCode: null,
            committedStandbyPassCode: null,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          };
          // STRICT PROTECTION: flexBooking stays ACTIVE and locked on laterSlot until BOTH accept!
          state.swapOffers.push(offer);
          req.status = 'OFFERED';
          req.updatedAtMs = nowMs;
          createdOffers.push(offer);
          matchedSwap = true;
          break;
        }
      }

      if (matchedSwap) break;
    }
  }

  return createdOffers;
}

/** PATCH /api/venues/:id */
export function patchVenueInState(
  state: FestivalWorldState,
  venueId: string,
  patch: VenuePatchPayload,
  nowMs = Date.now(),
): EngineResult<{ venue: LiveVenue }> {
  const idx = state.venues.findIndex((v) => v.id === venueId);
  if (idx === -1) {
    return { ok: false, status: 404, error: `Locația ${venueId} nu a fost găsită.` };
  }
  const updated = applyVenuePatch(state.venues[idx], patch, nowMs);
  state.venues[idx] = updated;
  if (updated.isLive && updated.serviceMode === 'TIME_SLOTS') {
    runSlotRedistributionInState(state, venueId, nowMs);
  }
  state.version += 1;
  return { ok: true, venue: updated };
}

/** Legacy POST /api/venues/:id/join-queue & leave-queue */
export function adjustVenueQueueInState(
  state: FestivalWorldState,
  venueId: string,
  direction: 'join' | 'leave',
  groupSize: unknown,
  nowMs = Date.now(),
): EngineResult<{ venue: LiveVenue }> {
  const idx = state.venues.findIndex((v) => v.id === venueId);
  if (idx === -1) {
    return { ok: false, status: 404, error: `Locația ${venueId} nu a fost găsită.` };
  }
  const updated =
    direction === 'join'
      ? applyQueueJoin(state.venues[idx], groupSize, nowMs)
      : applyQueueLeave(state.venues[idx], groupSize, nowMs);
  state.venues[idx] = updated;
  state.version += 1;
  return { ok: true, venue: updated };
}

/** POST /api/routes */
export function createActiveRouteInState(
  state: FestivalWorldState,
  input: {
    clientId: string;
    groupSize: number;
    stopVenueIds: string[];
    originId: FestivalZoneId;
    nextStage: FestivalStage | null;
    usableBudgetMinutes: number | null;
    windowId?: string | null;
    windowStartHHMM?: string | null;
    targetArrivalHHMM?: string | null;
  },
  nowMs = Date.now(),
): EngineResult<{ route: ActiveRoute }> {
  const clientId = String(input.clientId ?? '').trim();
  if (!clientId) {
    return { ok: false, status: 400, error: 'Lipsește clientId pentru sesiune.' };
  }
  const groupSize = clampGroupSize(input.groupSize);
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(input.stopVenueIds) ? input.stopVenueIds : []).filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      ),
    ),
  );
  if (uniqueIds.length === 0) {
    return { ok: false, status: 400, error: 'Alege cel puțin o oprire pentru rută.' };
  }

  const resolvedVenues: LiveVenue[] = [];
  for (const vid of uniqueIds) {
    const venue = state.venues.find((v) => v.id === vid);
    if (!venue) {
      return { ok: false, status: 404, error: `Locația ${vid} nu a fost găsită.` };
    }
    if (!venue.isLive) {
      return {
        ok: false,
        status: 400,
        error: `${venue.name} nu are date live publicate momentan.`,
      };
    }
    resolvedVenues.push(venue);
  }

  const originId: FestivalZoneId = isValidFestivalZone(input.originId)
    ? input.originId
    : 'ENTRY_QR';

  const passCode = mintUniquePassCode(state.issuedPassCodes);
  const stops: ActiveRouteStop[] = resolvedVenues.map((v) => ({
    venueId: v.id,
    venueName: v.name,
    status: 'EN_ROUTE',
    verifiedCount: null,
    checkedInAtMs: null,
  }));

  const route: ActiveRoute = {
    id: safeGenerateId('rt'),
    passCode,
    clientId,
    groupSize,
    originId,
    nextStage: input.nextStage ?? null,
    usableBudgetMinutes:
      typeof input.usableBudgetMinutes === 'number' && Number.isFinite(input.usableBudgetMinutes)
        ? Math.round(input.usableBudgetMinutes)
        : null,
    windowId: input.windowId ?? null,
    windowStartHHMM: input.windowStartHHMM ?? null,
    targetArrivalHHMM: input.targetArrivalHHMM ?? null,
    stops,
    status: 'ACTIVE',
    replacedByPassCode: null,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  for (const venue of resolvedVenues) {
    venue.virtualQueue = Math.min(500, venue.virtualQueue + groupSize);
    venue.updatedAtMs = nowMs;
  }

  state.routes.push(route);
  state.passCodeRegistry[passCode] = {
    passCode,
    kind: 'ROUTE',
    refId: route.id,
    status: 'ACTIVE',
    replacedByPassCode: null,
    reasonRo: null,
  };
  state.version += 1;

  return { ok: true, route };
}

/** POST /api/routes/:passCode/reroute */
export function rerouteActiveRouteInState(
  state: FestivalWorldState,
  rawPassCode: string,
  input: { clientId: string; oldVenueId: string; newVenueId: string },
  nowMs = Date.now(),
): EngineResult<{ route: ActiveRoute; oldPassCode: string }> {
  const passCode = rawPassCode.trim().toUpperCase().replace(/^#/, '');
  const clientId = String(input.clientId ?? '').trim();
  const route = state.routes.find((r) => r.passCode === passCode);
  if (!route) {
    return { ok: false, status: 404, error: `Ruta #${passCode} nu a fost găsită.` };
  }
  if (route.clientId !== clientId) {
    return { ok: false, status: 403, error: 'Nu poți modifica ruta altui participant.' };
  }
  if (route.status !== 'ACTIVE') {
    return { ok: false, status: 400, error: `Ruta #${passCode} nu mai este activă.` };
  }

  const stopIdx = route.stops.findIndex(
    (s) => s.venueId === input.oldVenueId && s.status === 'EN_ROUTE',
  );
  if (stopIdx === -1) {
    return {
      ok: false,
      status: 400,
      error: 'Oprirea selectată nu este activă (EN_ROUTE) în ruta ta.',
    };
  }
  if (route.stops.some((s) => s.venueId === input.newVenueId)) {
    return { ok: false, status: 400, error: 'Noua locație este deja în ruta ta.' };
  }

  const oldVenue = state.venues.find((v) => v.id === input.oldVenueId);
  const newVenue = state.venues.find((v) => v.id === input.newVenueId);
  if (!oldVenue || !newVenue) {
    return { ok: false, status: 404, error: 'Locația de rerutare nu a fost găsită.' };
  }
  if (!newVenue.isLive) {
    return {
      ok: false,
      status: 400,
      error: `${newVenue.name} nu are date live publicate momentan.`,
    };
  }

  // Atomic queue shift
  oldVenue.virtualQueue = Math.max(0, oldVenue.virtualQueue - route.groupSize);
  oldVenue.updatedAtMs = nowMs;
  newVenue.virtualQueue = Math.min(500, newVenue.virtualQueue + route.groupSize);
  newVenue.updatedAtMs = nowMs;

  // Mint fresh unique pass code & invalidate old code
  const newPassCode = mintUniquePassCode(state.issuedPassCodes);
  route.status = 'REPLACED';
  route.replacedByPassCode = newPassCode;
  route.updatedAtMs = nowMs;
  state.passCodeRegistry[passCode] = {
    passCode,
    kind: 'ROUTE',
    refId: route.id,
    status: 'REPLACED',
    replacedByPassCode: newPassCode,
    reasonRo: `Cod vechi invalidat în urma rerutării către ${newVenue.name} (cod nou #${newPassCode}).`,
  };

  const nextStops: ActiveRouteStop[] = route.stops.map((s, idx) =>
    idx === stopIdx
      ? {
          venueId: newVenue.id,
          venueName: newVenue.name,
          status: 'EN_ROUTE',
          verifiedCount: null,
          checkedInAtMs: null,
        }
      : { ...s },
  );

  const newRoute: ActiveRoute = {
    ...route,
    id: safeGenerateId('rt'),
    passCode: newPassCode,
    stops: nextStops,
    status: 'ACTIVE',
    replacedByPassCode: null,
    createdAtMs: route.createdAtMs,
    updatedAtMs: nowMs,
  };
  state.routes.push(newRoute);
  state.passCodeRegistry[newPassCode] = {
    passCode: newPassCode,
    kind: 'ROUTE',
    refId: newRoute.id,
    status: 'ACTIVE',
    replacedByPassCode: null,
    reasonRo: null,
  };
  state.version += 1;

  return { ok: true, route: newRoute, oldPassCode: passCode };
}

/** POST /api/routes/:passCode/cancel */
export function cancelActiveRouteInState(
  state: FestivalWorldState,
  rawPassCode: string,
  clientId: string,
  nowMs = Date.now(),
): EngineResult<{ route: ActiveRoute }> {
  const passCode = rawPassCode.trim().toUpperCase().replace(/^#/, '');
  const route = state.routes.find((r) => r.passCode === passCode);
  if (!route) {
    return { ok: false, status: 404, error: `Ruta #${passCode} nu a fost găsită.` };
  }
  if (route.clientId !== clientId.trim()) {
    return { ok: false, status: 403, error: 'Nu poți anula ruta altui participant.' };
  }
  if (route.status !== 'ACTIVE') {
    return { ok: false, status: 400, error: `Ruta #${passCode} nu mai este activă.` };
  }

  for (const stop of route.stops) {
    if (stop.status === 'EN_ROUTE') {
      const venue = state.venues.find((v) => v.id === stop.venueId);
      if (venue) {
        venue.virtualQueue = Math.max(0, venue.virtualQueue - route.groupSize);
        venue.updatedAtMs = nowMs;
      }
    }
  }

  route.status = 'CANCELLED';
  route.updatedAtMs = nowMs;
  state.passCodeRegistry[passCode] = {
    passCode,
    kind: 'ROUTE',
    refId: route.id,
    status: 'CANCELLED',
    replacedByPassCode: null,
    reasonRo: 'Ruta a fost anulată de client.',
  };
  state.version += 1;

  return { ok: true, route };
}

/** POST /api/venues/:id/slots */
export function addVenueSlotInState(
  state: FestivalWorldState,
  venueId: string,
  input: { startHHMM: string; capacity?: number; durationMinutes?: number },
  nowMs = Date.now(),
): EngineResult<{ slot: VenueTimeSlot; venue: LiveVenue }> {
  const venue = state.venues.find((v) => v.id === venueId);
  if (!venue) {
    return { ok: false, status: 404, error: `Locația ${venueId} nu a fost găsită.` };
  }

  const startMinutes = parseFestivalHHMMToMinutes(String(input.startHHMM ?? ''));
  if (startMinutes === null) {
    return {
      ok: false,
      status: 400,
      error: 'Ora de start trebuie să fie în intervalul festivalului (16:00 – 03:00, format HH:MM).',
    };
  }

  const capacity = clampInt(input.capacity, venue.slotCapacity, 1, 60);
  const durationMinutes = clampInt(input.durationMinutes, venue.slotDurationMinutes, 5, 90);
  const endMinutes = startMinutes + durationMinutes;
  const cutoffMinutes = startMinutes - 3;

  if (venue.slots.some((s) => s.startMinutes === startMinutes)) {
    return {
      ok: false,
      status: 409,
      error: `Există deja un slot la ora ${formatFestivalMinutes(startMinutes)} pentru ${venue.name}.`,
    };
  }

  const slot: VenueTimeSlot = {
    id: safeGenerateId('slot'),
    venueId: venue.id,
    startHHMM: formatFestivalMinutes(startMinutes),
    endHHMM: formatFestivalMinutes(endMinutes),
    cutoffHHMM: formatFestivalMinutes(cutoffMinutes),
    startMinutes,
    endMinutes,
    cutoffMinutes,
    capacity,
    durationMinutes,
  };

  venue.slots = [...venue.slots, slot].sort((a, b) => a.startMinutes - b.startMinutes);
  venue.slotCapacity = capacity;
  venue.slotDurationMinutes = durationMinutes;
  venue.updatedAtMs = nowMs;

  if (venue.isLive && venue.serviceMode === 'TIME_SLOTS') {
    runSlotRedistributionInState(state, venue.id, nowMs);
  }
  state.version += 1;

  return { ok: true, slot, venue };
}

/** DELETE /api/venues/:id/slots/:slotId */
export function deleteVenueSlotInState(
  state: FestivalWorldState,
  venueId: string,
  slotId: string,
  nowMs = Date.now(),
): EngineResult<{ venue: LiveVenue }> {
  const venue = state.venues.find((v) => v.id === venueId);
  if (!venue) {
    return { ok: false, status: 404, error: `Locația ${venueId} nu a fost găsită.` };
  }
  const slotIdx = venue.slots.findIndex((s) => s.id === slotId);
  if (slotIdx === -1) {
    return { ok: false, status: 404, error: 'Slotul nu a fost găsit.' };
  }

  const existingBooking = getActiveSlotBooking(state, slotId);
  if (existingBooking && existingBooking.status === 'CHECKED_IN') {
    return {
      ok: false,
      status: 400,
      error: 'Nu poți șterge un slot care are deja check-in verificat.',
    };
  }

  if (existingBooking) {
    existingBooking.status = 'CANCELLED';
    existingBooking.updatedAtMs = nowMs;
    state.passCodeRegistry[existingBooking.passCode] = {
      passCode: existingBooking.passCode,
      kind: 'SLOT_BOOKING',
      refId: existingBooking.id,
      status: 'CANCELLED',
      replacedByPassCode: null,
      reasonRo: 'Slotul a fost eliminat de manager.',
    };
    withdrawPendingOffersForBooking(
      state,
      existingBooking.id,
      'Slotul a fost eliminat de manager.',
      nowMs,
    );
  }

  withdrawPendingOffersForSlot(
    state,
    slotId,
    'Slotul a fost eliminat de manager.',
    nowMs,
  );

  venue.slots = venue.slots.filter((s) => s.id !== slotId);
  venue.updatedAtMs = nowMs;
  state.version += 1;

  return { ok: true, venue };
}

/** POST /api/venues/:id/slots/:slotId/walk-in */
export function occupySlotWalkInState(
  state: FestivalWorldState,
  venueId: string,
  slotId: string,
  groupSizeInput: unknown,
  nowMs = Date.now(),
): EngineResult<{ booking: SlotBooking }> {
  const venue = state.venues.find((v) => v.id === venueId);
  if (!venue) {
    return { ok: false, status: 404, error: `Locația ${venueId} nu a fost găsită.` };
  }
  const slot = venue.slots.find((s) => s.id === slotId);
  if (!slot) {
    return { ok: false, status: 404, error: 'Slotul nu a fost găsit.' };
  }
  if (getActiveSlotBooking(state, slot.id)) {
    return { ok: false, status: 409, error: 'Slotul este deja ocupat.' };
  }

  const groupSize = clampInt(groupSizeInput, slot.capacity, 1, slot.capacity);

  // If a pending swap/direct offer was targeting this open slot, withdraw it cleanly & keep B_flex untouched!
  withdrawPendingOffersForSlot(
    state,
    slot.id,
    'Slotul a fost ocupat între timp de un grup Walk-in. Rezervarea ta actuală rămâne 100% protejată.',
    nowMs,
  );

  const passCode = mintUniquePassCode(state.issuedPassCodes);
  const booking: SlotBooking = {
    id: safeGenerateId('bk'),
    passCode,
    venueId: venue.id,
    venueName: venue.name,
    slotId: slot.id,
    startHHMM: slot.startHHMM,
    endHHMM: slot.endHHMM,
    cutoffHHMM: slot.cutoffHHMM,
    startMinutes: slot.startMinutes,
    endMinutes: slot.endMinutes,
    cutoffMinutes: slot.cutoffMinutes,
    clientId: null,
    groupSize,
    source: 'WALK_IN',
    currentZone: 'ENTRY_QR',
    availableFromMinutes: state.festivalClockMinutes,
    nextStage: null,
    targetStageArrivalMinutes: null,
    openToEarlier: false,
    status: 'ACTIVE',
    verifiedCount: null,
    checkedInAtMs: null,
    replacedByPassCode: null,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  state.slotBookings.push(booking);
  state.passCodeRegistry[passCode] = {
    passCode,
    kind: 'SLOT_BOOKING',
    refId: booking.id,
    status: 'ACTIVE',
    replacedByPassCode: null,
    reasonRo: null,
  };
  venue.updatedAtMs = nowMs;
  state.version += 1;

  return { ok: true, booking };
}

/** POST /api/slots/book */
export function bookSlotDirectInState(
  state: FestivalWorldState,
  input: {
    clientId: string;
    venueId: string;
    slotId: string;
    groupSize: number;
    currentZone: FestivalZoneId;
    availableFromMinutes: number;
    nextStage: FestivalStage | null;
    targetStageArrivalMinutes: number | null;
    openToEarlier?: boolean;
  },
  nowMs = Date.now(),
): EngineResult<{ booking: SlotBooking }> {
  const clientId = String(input.clientId ?? '').trim();
  if (!clientId) {
    return { ok: false, status: 400, error: 'Lipsește clientId pentru rezervare.' };
  }
  const venue = state.venues.find((v) => v.id === input.venueId);
  if (!venue || !venue.isLive || venue.serviceMode !== 'TIME_SLOTS') {
    return {
      ok: false,
      status: 404,
      error: 'Locația nu acceptă rezervări pe sloturi momentan.',
    };
  }
  const slot = venue.slots.find((s) => s.id === input.slotId);
  if (!slot) {
    return { ok: false, status: 404, error: 'Slotul ales nu a fost găsit.' };
  }
  if (getActiveSlotBooking(state, slot.id)) {
    return {
      ok: false,
      status: 409,
      error: `Slotul ${slot.startHHMM} a fost deja ocupat. Poți intra în Standby.`,
    };
  }

  const currentZone: FestivalZoneId = isValidFestivalZone(input.currentZone)
    ? input.currentZone
    : 'ENTRY_QR';
  const groupSize = clampGroupSize(input.groupSize);
  const availableFromMinutes =
    typeof input.availableFromMinutes === 'number' && Number.isFinite(input.availableFromMinutes)
      ? Math.round(input.availableFromMinutes)
      : state.festivalClockMinutes;
  const targetStageArrivalMinutes =
    typeof input.targetStageArrivalMinutes === 'number' &&
    Number.isFinite(input.targetStageArrivalMinutes)
      ? Math.round(input.targetStageArrivalMinutes)
      : null;

  const evalRes = evaluateSlotFeasibility(
    {
      groupSize,
      originZone: currentZone,
      availableFromMinutes,
      nextStage: input.nextStage ?? null,
      targetStageArrivalMinutes,
      festivalClockMinutes: state.festivalClockMinutes,
    },
    venue,
    slot,
  );
  if (!evalRes.feasible) {
    return {
      ok: false,
      status: 400,
      error: evalRes.reasonRo ?? 'Slotul nu este compatibil cu programul tău.',
    };
  }

  // If a pending offer was targeting this open slot, withdraw it cleanly
  withdrawPendingOffersForSlot(
    state,
    slot.id,
    'Slotul a fost rezervat direct între timp. Rezervarea ta actuală rămâne 100% protejată.',
    nowMs,
  );

  const passCode = mintUniquePassCode(state.issuedPassCodes);
  const booking: SlotBooking = {
    id: safeGenerateId('bk'),
    passCode,
    venueId: venue.id,
    venueName: venue.name,
    slotId: slot.id,
    startHHMM: slot.startHHMM,
    endHHMM: slot.endHHMM,
    cutoffHHMM: slot.cutoffHHMM,
    startMinutes: slot.startMinutes,
    endMinutes: slot.endMinutes,
    cutoffMinutes: slot.cutoffMinutes,
    clientId,
    groupSize,
    source: 'DIRECT',
    currentZone,
    availableFromMinutes,
    nextStage: input.nextStage ?? null,
    targetStageArrivalMinutes,
    openToEarlier: Boolean(input.openToEarlier),
    status: 'ACTIVE',
    verifiedCount: null,
    checkedInAtMs: null,
    replacedByPassCode: null,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  state.slotBookings.push(booking);
  state.passCodeRegistry[passCode] = {
    passCode,
    kind: 'SLOT_BOOKING',
    refId: booking.id,
    status: 'ACTIVE',
    replacedByPassCode: null,
    reasonRo: null,
  };
  venue.updatedAtMs = nowMs;

  if (booking.openToEarlier) {
    runSlotRedistributionInState(state, venue.id, nowMs);
  }
  state.version += 1;

  return { ok: true, booking };
}

/** PATCH /api/slots/bookings/:bookingId */
export function updateSlotBookingInState(
  state: FestivalWorldState,
  bookingId: string,
  input: {
    clientId: string;
    openToEarlier?: boolean;
    currentZone?: FestivalZoneId;
  },
  nowMs = Date.now(),
): EngineResult<{ booking: SlotBooking }> {
  const booking = state.slotBookings.find((b) => b.id === bookingId);
  if (!booking) {
    return { ok: false, status: 404, error: 'Rezervarea nu a fost găsită.' };
  }
  if (booking.clientId !== input.clientId.trim()) {
    return { ok: false, status: 403, error: 'Nu poți modifica rezervarea altui grup.' };
  }
  if (booking.status !== 'ACTIVE') {
    return { ok: false, status: 400, error: 'Rezervarea nu mai este activă.' };
  }

  if (input.currentZone !== undefined && isValidFestivalZone(input.currentZone)) {
    booking.currentZone = input.currentZone;
  }
  if (input.openToEarlier !== undefined) {
    booking.openToEarlier = Boolean(input.openToEarlier);
  }
  booking.updatedAtMs = nowMs;

  if (!booking.openToEarlier) {
    withdrawPendingOffersForBooking(
      state,
      booking.id,
      'Grupul a dezactivat opțiunea de mutare mai devreme. Rezervarea inițială rămâne activă.',
      nowMs,
    );
  }

  // Re-evaluate redistribution (turning ON openToEarlier or changing zone may unlock a 1-hop swap!)
  runSlotRedistributionInState(state, booking.venueId, nowMs);
  state.version += 1;

  return { ok: true, booking };
}

/** POST /api/slots/bookings/:bookingId/cancel */
export function cancelSlotBookingInState(
  state: FestivalWorldState,
  bookingId: string,
  actor: { role: 'staff' } | { role: 'client'; clientId: string },
  nowMs = Date.now(),
): EngineResult<{ booking: SlotBooking; triggeredOffers: SwapOffer[] }> {
  const booking = state.slotBookings.find((b) => b.id === bookingId);
  if (!booking) {
    return { ok: false, status: 404, error: 'Rezervarea nu a fost găsită.' };
  }
  if (actor.role === 'client' && booking.clientId !== actor.clientId.trim()) {
    return { ok: false, status: 403, error: 'Nu poți anula rezervarea altui grup.' };
  }
  if (booking.status !== 'ACTIVE') {
    return {
      ok: false,
      status: 400,
      error:
        booking.status === 'CHECKED_IN'
          ? 'Rezervarea are deja check-in verificat.'
          : 'Rezervarea nu mai este activă.',
    };
  }

  booking.status = 'CANCELLED';
  booking.updatedAtMs = nowMs;
  state.passCodeRegistry[booking.passCode] = {
    passCode: booking.passCode,
    kind: 'SLOT_BOOKING',
    refId: booking.id,
    status: 'CANCELLED',
    replacedByPassCode: null,
    reasonRo:
      actor.role === 'staff'
        ? 'Anulată / No-Show de către manager.'
        : 'Rezervare anulată de participant.',
  };

  withdrawPendingOffersForBooking(
    state,
    booking.id,
    'Rezervarea implicată în swap a fost anulată.',
    nowMs,
  );

  // Freeing this slot immediately triggers FIFO direct standby & organic 1-hop swap!
  const triggeredOffers = runSlotRedistributionInState(state, booking.venueId, nowMs);
  state.version += 1;

  return { ok: true, booking, triggeredOffers };
}

/** POST /api/slots/standby */
export function joinSlotStandbyInState(
  state: FestivalWorldState,
  input: {
    clientId: string;
    venueId: string;
    groupSize: number;
    originZone: FestivalZoneId;
    availableFromMinutes: number;
    nextStage: FestivalStage | null;
    targetStageArrivalMinutes: number | null;
    compatibleSlotIds?: string[];
  },
  nowMs = Date.now(),
): EngineResult<{ standbyRequest: SlotStandbyRequest; triggeredOffers: SwapOffer[] }> {
  const clientId = String(input.clientId ?? '').trim();
  if (!clientId) {
    return { ok: false, status: 400, error: 'Lipsește clientId pentru standby.' };
  }
  const venue = state.venues.find((v) => v.id === input.venueId);
  if (!venue || !venue.isLive || venue.serviceMode !== 'TIME_SLOTS') {
    return { ok: false, status: 404, error: 'Locația nu are sloturi active momentan.' };
  }
  const groupSize = clampGroupSize(input.groupSize);
  const originZone: FestivalZoneId = isValidFestivalZone(input.originZone)
    ? input.originZone
    : 'ENTRY_QR';
  const availableFromMinutes =
    typeof input.availableFromMinutes === 'number' && Number.isFinite(input.availableFromMinutes)
      ? Math.round(input.availableFromMinutes)
      : state.festivalClockMinutes;
  const targetStageArrivalMinutes =
    typeof input.targetStageArrivalMinutes === 'number' &&
    Number.isFinite(input.targetStageArrivalMinutes)
      ? Math.round(input.targetStageArrivalMinutes)
      : null;

  // Verify at least one published slot is structurally compatible with this group's constraints
  const compatibleSlots = venue.slots.filter(
    (slot) =>
      evaluateSlotFeasibility(
        {
          groupSize,
          originZone,
          availableFromMinutes,
          nextStage: input.nextStage ?? null,
          targetStageArrivalMinutes,
          festivalClockMinutes: state.festivalClockMinutes,
        },
        venue,
        slot,
      ).feasible,
  );

  if (compatibleSlots.length === 0) {
    return {
      ok: false,
      status: 400,
      error:
        groupSize > venue.slotCapacity
          ? `Grupul de ${groupSize} pers. depășește capacitatea maximă de ${venue.slotCapacity} pers./slot.`
          : 'Niciun slot publicat nu se încadrează în programul tău fără să ratezi concertul.',
    };
  }

  // Prevent duplicate active standby for the same client at the same venue
  const existing = state.standbyRequests.find(
    (r) =>
      r.clientId === clientId &&
      r.venueId === venue.id &&
      (r.status === 'WAITING' || r.status === 'OFFERED'),
  );
  if (existing) {
    return { ok: true, standbyRequest: existing, triggeredOffers: [] };
  }

  const standbyRequest: SlotStandbyRequest = {
    id: safeGenerateId('stb'),
    venueId: venue.id,
    venueName: venue.name,
    clientId,
    groupSize,
    originZone,
    availableFromMinutes,
    nextStage: input.nextStage ?? null,
    targetStageArrivalMinutes,
    compatibleSlotIds: compatibleSlots.map((s) => s.id),
    status: 'WAITING',
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  state.standbyRequests.push(standbyRequest);
  const triggeredOffers = runSlotRedistributionInState(state, venue.id, nowMs);
  state.version += 1;

  return { ok: true, standbyRequest, triggeredOffers };
}

/** POST /api/slots/standby/:requestId/cancel */
export function cancelSlotStandbyInState(
  state: FestivalWorldState,
  requestId: string,
  clientId: string,
  nowMs = Date.now(),
): EngineResult<{ standbyRequest: SlotStandbyRequest }> {
  const req = state.standbyRequests.find((r) => r.id === requestId);
  if (!req) {
    return { ok: false, status: 404, error: 'Cererea de standby nu a fost găsită.' };
  }
  if (req.clientId !== clientId.trim()) {
    return { ok: false, status: 403, error: 'Nu poți anula standby-ul altui grup.' };
  }
  if (req.status !== 'WAITING' && req.status !== 'OFFERED') {
    return { ok: false, status: 400, error: 'Cererea de standby nu mai este activă.' };
  }

  req.status = 'CANCELLED';
  req.updatedAtMs = nowMs;

  for (const offer of state.swapOffers) {
    if (offer.status === 'PENDING' && offer.standbyRequestId === req.id) {
      offer.status = 'WITHDRAWN';
      offer.reasonRo = 'Grupul din standby s-a retras din listă. Rezervarea inițială rămâne activă.';
      offer.updatedAtMs = nowMs;
    }
  }

  runSlotRedistributionInState(state, req.venueId, nowMs);
  state.version += 1;
  return { ok: true, standbyRequest: req };
}

/** POST /api/swaps/:offerId/respond */
export function respondToSwapOfferInState(
  state: FestivalWorldState,
  offerId: string,
  input: { clientId: string; accept: boolean },
  nowMs = Date.now(),
): EngineResult<{
  offer: SwapOffer;
  committed: boolean;
  messageRo: string;
  newBooking?: SlotBooking;
}> {
  const clientId = String(input.clientId ?? '').trim();
  const offer = state.swapOffers.find((o) => o.id === offerId);
  if (!offer) {
    return { ok: false, status: 404, error: 'Oferta nu a fost găsită.' };
  }
  if (offer.status !== 'PENDING') {
    return {
      ok: false,
      status: 409,
      error: offer.reasonRo ?? 'Oferta nu mai este disponibilă.',
    };
  }

  const isFlex = offer.kind === 'ONE_HOP_SWAP' && offer.flexClientId === clientId;
  const isStandby = offer.standbyClientId === clientId;
  if (!isFlex && !isStandby) {
    return {
      ok: false,
      status: 403,
      error: 'Această ofertă aparține altor participanți.',
    };
  }

  const standbyReq = state.standbyRequests.find((r) => r.id === offer.standbyRequestId);
  const venue = state.venues.find((v) => v.id === offer.venueId);

  if (!input.accept) {
    offer.status = 'DECLINED';
    offer.reasonRo = isFlex
      ? 'Grupul cu rezervare a ales să păstreze slotul actual. Biletul rămâne 100% activ.'
      : 'Grupul din standby a refuzat oferta. Rezervarea inițială rămâne 100% protejată.';
    offer.updatedAtMs = nowMs;

    const sig =
      offer.kind === 'DIRECT_STANDBY'
        ? `DIRECT:${offer.openSlotId}:${offer.standbyRequestId}`
        : `SWAP:${offer.openSlotId}:${offer.flexBookingId}:${offer.standbyRequestId}`;
    if (!state.declinedOfferSignatures.includes(sig)) {
      state.declinedOfferSignatures.push(sig);
    }

    if (standbyReq && standbyReq.status === 'OFFERED') {
      standbyReq.status = 'WAITING';
      standbyReq.updatedAtMs = nowMs;
    }

    runSlotRedistributionInState(state, offer.venueId, nowMs);
    state.version += 1;

    return {
      ok: true,
      offer,
      committed: false,
      messageRo: offer.reasonRo,
    };
  }

  // Accept
  if (isFlex) offer.flexAccepted = true;
  if (isStandby) offer.standbyAccepted = true;
  offer.updatedAtMs = nowMs;

  if (!offer.flexAccepted || !offer.standbyAccepted) {
    state.version += 1;
    return {
      ok: true,
      offer,
      committed: false,
      messageRo: 'Ai acceptat — așteptăm confirmarea celuilalt grup.',
    };
  }

  // Dual approval reached (or direct standby accepted): ATOMIC re-validation & commit!
  if (!venue || !venue.isLive || venue.serviceMode !== 'TIME_SLOTS') {
    offer.status = 'WITHDRAWN';
    offer.reasonRo = 'Locația nu mai acceptă rezervări pe sloturi.';
    offer.updatedAtMs = nowMs;
    if (standbyReq && standbyReq.status === 'OFFERED') {
      standbyReq.status = 'WAITING';
      standbyReq.updatedAtMs = nowMs;
    }
    state.version += 1;
    return { ok: false, status: 409, error: offer.reasonRo, stateMutated: true };
  }

  const openSlot = venue.slots.find((s) => s.id === offer.openSlotId);
  if (!openSlot || getActiveSlotBooking(state, openSlot.id)) {
    offer.status = 'WITHDRAWN';
    offer.reasonRo =
      'Slotul liber a fost ocupat între timp. Rezervarea inițială a rămas protejată.';
    offer.updatedAtMs = nowMs;
    if (standbyReq && standbyReq.status === 'OFFERED') {
      standbyReq.status = 'WAITING';
      standbyReq.updatedAtMs = nowMs;
    }
    state.version += 1;
    return { ok: false, status: 409, error: offer.reasonRo, stateMutated: true };
  }

  if (!standbyReq || standbyReq.status !== 'OFFERED') {
    offer.status = 'WITHDRAWN';
    offer.reasonRo = 'Cererea de standby nu mai este activă.';
    offer.updatedAtMs = nowMs;
    state.version += 1;
    return { ok: false, status: 409, error: offer.reasonRo, stateMutated: true };
  }

  if (offer.kind === 'DIRECT_STANDBY') {
    const evalOpen = evaluateSlotFeasibility(
      {
        groupSize: standbyReq.groupSize,
        originZone: standbyReq.originZone,
        availableFromMinutes: standbyReq.availableFromMinutes,
        nextStage: standbyReq.nextStage,
        targetStageArrivalMinutes: standbyReq.targetStageArrivalMinutes,
        festivalClockMinutes: state.festivalClockMinutes,
      },
      venue,
      openSlot,
    );
    if (!evalOpen.feasible) {
      offer.status = 'WITHDRAWN';
      offer.reasonRo = evalOpen.reasonRo ?? 'Constrângerile de program nu mai permit intrarea.';
      offer.updatedAtMs = nowMs;
      standbyReq.status = 'WAITING';
      standbyReq.updatedAtMs = nowMs;
      state.version += 1;
      return { ok: false, status: 409, error: offer.reasonRo, stateMutated: true };
    }

    const newStandbyCode = mintUniquePassCode(state.issuedPassCodes);
    const newBooking: SlotBooking = {
      id: safeGenerateId('bk'),
      passCode: newStandbyCode,
      venueId: venue.id,
      venueName: venue.name,
      slotId: openSlot.id,
      startHHMM: openSlot.startHHMM,
      endHHMM: openSlot.endHHMM,
      cutoffHHMM: openSlot.cutoffHHMM,
      startMinutes: openSlot.startMinutes,
      endMinutes: openSlot.endMinutes,
      cutoffMinutes: openSlot.cutoffMinutes,
      clientId: standbyReq.clientId,
      groupSize: standbyReq.groupSize,
      source: 'STANDBY_DIRECT',
      currentZone: standbyReq.originZone,
      availableFromMinutes: standbyReq.availableFromMinutes,
      nextStage: standbyReq.nextStage,
      targetStageArrivalMinutes: standbyReq.targetStageArrivalMinutes,
      openToEarlier: false,
      status: 'ACTIVE',
      verifiedCount: null,
      checkedInAtMs: null,
      replacedByPassCode: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };

    state.slotBookings.push(newBooking);
    state.passCodeRegistry[newStandbyCode] = {
      passCode: newStandbyCode,
      kind: 'SLOT_BOOKING',
      refId: newBooking.id,
      status: 'ACTIVE',
      replacedByPassCode: null,
      reasonRo: null,
    };
    standbyReq.status = 'FULFILLED';
    standbyReq.updatedAtMs = nowMs;
    offer.status = 'COMMITTED';
    offer.committedStandbyPassCode = newStandbyCode;
    offer.reasonRo = `Loc confirmat din Standby la ${openSlot.startHHMM}! Cod nou #${newStandbyCode}.`;
    offer.updatedAtMs = nowMs;
    venue.kpis.standbySwapRecovered += standbyReq.groupSize;
    venue.updatedAtMs = nowMs;
    state.version += 1;

    return {
      ok: true,
      offer,
      committed: true,
      messageRo: offer.reasonRo,
      newBooking,
    };
  }

  // ONE_HOP_SWAP atomic commit
  const flexBooking = state.slotBookings.find((b) => b.id === offer.flexBookingId);
  const laterSlot = venue.slots.find((s) => s.id === offer.laterSlotId);
  if (!flexBooking || flexBooking.status !== 'ACTIVE' || !laterSlot) {
    offer.status = 'WITHDRAWN';
    offer.reasonRo = 'Rezervarea flexibilă nu mai este disponibilă pentru rocadă.';
    offer.updatedAtMs = nowMs;
    standbyReq.status = 'WAITING';
    standbyReq.updatedAtMs = nowMs;
    state.version += 1;
    return { ok: false, status: 409, error: offer.reasonRo, stateMutated: true };
  }

  const evalFlex = evaluateSlotFeasibility(
    {
      groupSize: flexBooking.groupSize,
      originZone: flexBooking.currentZone,
      availableFromMinutes: flexBooking.availableFromMinutes,
      nextStage: flexBooking.nextStage,
      targetStageArrivalMinutes: flexBooking.targetStageArrivalMinutes,
      festivalClockMinutes: state.festivalClockMinutes,
    },
    venue,
    openSlot,
  );
  const evalWait = evaluateSlotFeasibility(
    {
      groupSize: standbyReq.groupSize,
      originZone: standbyReq.originZone,
      availableFromMinutes: standbyReq.availableFromMinutes,
      nextStage: standbyReq.nextStage,
      targetStageArrivalMinutes: standbyReq.targetStageArrivalMinutes,
      festivalClockMinutes: state.festivalClockMinutes,
    },
    venue,
    laterSlot,
  );
  if (!evalFlex.feasible || !evalWait.feasible) {
    offer.status = 'WITHDRAWN';
    offer.reasonRo =
      evalFlex.reasonRo ??
      evalWait.reasonRo ??
      'Constrângerile de program nu mai permit rocada.';
    offer.updatedAtMs = nowMs;
    standbyReq.status = 'WAITING';
    standbyReq.updatedAtMs = nowMs;
    state.version += 1;
    return { ok: false, status: 409, error: offer.reasonRo, stateMutated: true };
  }

  // Mint TWO brand-new unique pass codes and invalidate old flex pass code
  const newFlexCode = mintUniquePassCode(state.issuedPassCodes);
  const newStandbyCode = mintUniquePassCode(state.issuedPassCodes);

  flexBooking.status = 'REPLACED';
  flexBooking.replacedByPassCode = newFlexCode;
  flexBooking.updatedAtMs = nowMs;
  state.passCodeRegistry[flexBooking.passCode] = {
    passCode: flexBooking.passCode,
    kind: 'SLOT_BOOKING',
    refId: flexBooking.id,
    status: 'REPLACED',
    replacedByPassCode: newFlexCode,
    reasonRo: `Cod vechi invalidat în urma mutării pe alt slot (cod nou #${newFlexCode}).`,
  };

  const newFlexBooking: SlotBooking = {
    id: safeGenerateId('bk'),
    passCode: newFlexCode,
    venueId: venue.id,
    venueName: venue.name,
    slotId: openSlot.id,
    startHHMM: openSlot.startHHMM,
    endHHMM: openSlot.endHHMM,
    cutoffHHMM: openSlot.cutoffHHMM,
    startMinutes: openSlot.startMinutes,
    endMinutes: openSlot.endMinutes,
    cutoffMinutes: openSlot.cutoffMinutes,
    clientId: flexBooking.clientId,
    groupSize: flexBooking.groupSize,
    source: 'SWAP_FLEX_MOVED',
    currentZone: flexBooking.currentZone,
    availableFromMinutes: flexBooking.availableFromMinutes,
    nextStage: flexBooking.nextStage,
    targetStageArrivalMinutes: flexBooking.targetStageArrivalMinutes,
    openToEarlier: false,
    status: 'ACTIVE',
    verifiedCount: null,
    checkedInAtMs: null,
    replacedByPassCode: null,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  const newStandbyBooking: SlotBooking = {
    id: safeGenerateId('bk'),
    passCode: newStandbyCode,
    venueId: venue.id,
    venueName: venue.name,
    slotId: laterSlot.id,
    startHHMM: laterSlot.startHHMM,
    endHHMM: laterSlot.endHHMM,
    cutoffHHMM: laterSlot.cutoffHHMM,
    startMinutes: laterSlot.startMinutes,
    endMinutes: laterSlot.endMinutes,
    cutoffMinutes: laterSlot.cutoffMinutes,
    clientId: standbyReq.clientId,
    groupSize: standbyReq.groupSize,
    source: 'STANDBY_SWAP',
    currentZone: standbyReq.originZone,
    availableFromMinutes: standbyReq.availableFromMinutes,
    nextStage: standbyReq.nextStage,
    targetStageArrivalMinutes: standbyReq.targetStageArrivalMinutes,
    openToEarlier: false,
    status: 'ACTIVE',
    verifiedCount: null,
    checkedInAtMs: null,
    replacedByPassCode: null,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  state.slotBookings.push(newFlexBooking, newStandbyBooking);
  state.passCodeRegistry[newFlexCode] = {
    passCode: newFlexCode,
    kind: 'SLOT_BOOKING',
    refId: newFlexBooking.id,
    status: 'ACTIVE',
    replacedByPassCode: null,
    reasonRo: null,
  };
  state.passCodeRegistry[newStandbyCode] = {
    passCode: newStandbyCode,
    kind: 'SLOT_BOOKING',
    refId: newStandbyBooking.id,
    status: 'ACTIVE',
    replacedByPassCode: null,
    reasonRo: null,
  };

  standbyReq.status = 'FULFILLED';
  standbyReq.updatedAtMs = nowMs;
  offer.status = 'COMMITTED';
  offer.committedFlexPassCode = newFlexCode;
  offer.committedStandbyPassCode = newStandbyCode;
  offer.reasonRo = `Rocadă confirmată! ${openSlot.startHHMM} → #${newFlexCode}, ${laterSlot.startHHMM} → #${newStandbyCode}.`;
  offer.updatedAtMs = nowMs;

  venue.kpis.standbySwapRecovered += standbyReq.groupSize;
  venue.updatedAtMs = nowMs;
  state.version += 1;

  return {
    ok: true,
    offer,
    committed: true,
    messageRo: offer.reasonRo,
    newBooking: isFlex ? newFlexBooking : newStandbyBooking,
  };
}

/** POST /api/checkin — Unified verified check-in for BOTH continuous routes and slotted bookings */
export function verifyCheckInInState(
  state: FestivalWorldState,
  input: { venueId: string; passCode: string; presentCount?: number },
  nowMs = Date.now(),
): EngineResult<{
  kind: 'ROUTE' | 'SLOT_BOOKING';
  passCode: string;
  bookedSize: number;
  presentCount: number;
  messageRo: string;
}> {
  const venue = state.venues.find((v) => v.id === input.venueId);
  if (!venue) {
    return { ok: false, status: 404, error: `Locația ${input.venueId} nu a fost găsită.` };
  }

  const passCode = String(input.passCode ?? '')
    .trim()
    .toUpperCase()
    .replace(/^#/, '');
  if (!passCode) {
    return { ok: false, status: 400, error: 'Introdu codul de pass (4 caractere).' };
  }

  const entry = state.passCodeRegistry[passCode];
  if (!entry) {
    return { ok: false, status: 404, error: `Codul #${passCode} nu a fost găsit.` };
  }

  if (entry.status === 'REPLACED') {
    return {
      ok: false,
      status: 400,
      error: entry.reasonRo ?? 'Cod vechi invalidat în urma mutării pe alt slot.',
    };
  }

  if (entry.status === 'CANCELLED') {
    return {
      ok: false,
      status: 400,
      error: `Codul #${passCode} aparține unei rezervări anulate.`,
    };
  }

  if (entry.kind === 'SLOT_BOOKING') {
    const booking = state.slotBookings.find((b) => b.id === entry.refId);
    if (!booking) {
      return { ok: false, status: 404, error: `Rezervarea #${passCode} nu a fost găsită.` };
    }
    if (booking.venueId !== venue.id) {
      return {
        ok: false,
        status: 400,
        error: `Codul #${passCode} este emis pentru ${booking.venueName}, nu pentru ${venue.name}.`,
      };
    }
    if (booking.status === 'CHECKED_IN') {
      venue.kpis.duplicateScansBlocked += 1;
      venue.updatedAtMs = nowMs;
      state.version += 1;
      return {
        ok: false,
        status: 409,
        error: `Scanare duplicat respinsă! Codul #${passCode} a fost deja validat aici.`,
        stateMutated: true,
      };
    }
    if (booking.status !== 'ACTIVE') {
      return { ok: false, status: 400, error: `Codul #${passCode} nu mai este activ.` };
    }

    const present = clampInt(input.presentCount, booking.groupSize, 1, booking.groupSize);
    booking.status = 'CHECKED_IN';
    booking.verifiedCount = present;
    booking.checkedInAtMs = nowMs;
    booking.updatedAtMs = nowMs;

    venue.kpis.verifiedAttendance += present;
    venue.updatedAtMs = nowMs;

    // If this booking had a pending swap offer, withdraw it cleanly now that they checked in
    withdrawPendingOffersForBooking(
      state,
      booking.id,
      'Grupul a făcut deja check-in pe slotul inițial.',
      nowMs,
    );

    state.version += 1;
    return {
      ok: true,
      kind: 'SLOT_BOOKING',
      passCode,
      bookedSize: booking.groupSize,
      presentCount: present,
      messageRo: `Check-in validat pentru #${passCode} (${present}/${booking.groupSize} pers. · slot ${booking.startHHMM}).`,
    };
  }

  // Continuous multi-stop route check-in
  const route = state.routes.find((r) => r.id === entry.refId);
  if (!route) {
    return { ok: false, status: 404, error: `Ruta #${passCode} nu a fost găsită.` };
  }
  const stop = route.stops.find((s) => s.venueId === venue.id);
  if (!stop) {
    return {
      ok: false,
      status: 400,
      error: `Ruta #${passCode} nu include locația ${venue.name}.`,
    };
  }
  if (stop.status === 'CHECKED_IN') {
    venue.kpis.duplicateScansBlocked += 1;
    venue.updatedAtMs = nowMs;
    state.version += 1;
    return {
      ok: false,
      status: 409,
      error: `Scanare duplicat respinsă! Codul #${passCode} a fost deja validat aici.`,
      stateMutated: true,
    };
  }
  if (route.status !== 'ACTIVE') {
    return { ok: false, status: 400, error: `Ruta #${passCode} nu mai este activă.` };
  }

  const present = clampInt(input.presentCount, route.groupSize, 1, route.groupSize);
  stop.status = 'CHECKED_IN';
  stop.verifiedCount = present;
  stop.checkedInAtMs = nowMs;

  // Decrement virtualQueue by booked groupSize upon arrival at this stop
  venue.virtualQueue = Math.max(0, venue.virtualQueue - route.groupSize);
  venue.kpis.verifiedAttendance += present;
  venue.updatedAtMs = nowMs;

  if (route.stops.every((s) => s.status === 'CHECKED_IN')) {
    route.status = 'COMPLETED';
  }
  route.updatedAtMs = nowMs;
  state.version += 1;

  return {
    ok: true,
    kind: 'ROUTE',
    passCode,
    bookedSize: route.groupSize,
    presentCount: present,
    messageRo: `Check-in validat pentru ruta #${passCode} (${present}/${route.groupSize} pers. prezenți).`,
  };
}

/**
 * Projects the world state into a privacy-isolated snapshot for the requesting scope:
 * - Client scope receives ONLY their own routes, slotBookings, standbyRequests, and offers.
 * - Staff scope receives full operational bookings/standby/offers/routes for console management.
 */
export function projectSnapshot(
  state: FestivalWorldState,
  scope: SnapshotScope,
  nowMs = Date.now(),
): LiveVenuesSnapshot {
  const occupiedSlotIds = Array.from(
    new Set(
      state.slotBookings
        .filter((b) => b.status === 'ACTIVE' || b.status === 'CHECKED_IN')
        .map((b) => b.slotId),
    ),
  );

  const lockedSwapSlotIds = Array.from(
    new Set(
      state.swapOffers
        .filter((o) => o.status === 'PENDING' && o.kind === 'ONE_HOP_SWAP' && o.laterSlotId)
        .map((o) => o.laterSlotId as string),
    ),
  );

  if (scope.kind === 'staff') {
    return {
      version: state.version,
      serverNowMs: nowMs,
      festivalClockMinutes: state.festivalClockMinutes,
      venues: state.venues,
      occupiedSlotIds,
      lockedSwapSlotIds,
      myRoutes: [],
      mySlotBookings: [],
      myStandbyRequests: [],
      myOffers: [],
      staffRoutes: state.routes.filter((r) => r.status === 'ACTIVE' || r.status === 'COMPLETED'),
      staffSlotBookings: state.slotBookings.filter(
        (b) => b.status === 'ACTIVE' || b.status === 'CHECKED_IN',
      ),
      staffStandbyRequests: state.standbyRequests.filter(
        (r) => r.status === 'WAITING' || r.status === 'OFFERED',
      ),
      staffSwapOffers: state.swapOffers.filter(
        (o) => o.status === 'PENDING' || nowMs - o.updatedAtMs < 120_000,
      ),
    };
  }

  if (scope.kind === 'client') {
    const cid = scope.clientId;
    return {
      version: state.version,
      serverNowMs: nowMs,
      festivalClockMinutes: state.festivalClockMinutes,
      venues: state.venues,
      occupiedSlotIds,
      lockedSwapSlotIds,
      myRoutes: state.routes.filter(
        (r) => r.clientId === cid && (r.status === 'ACTIVE' || r.status === 'COMPLETED'),
      ),
      mySlotBookings: state.slotBookings.filter(
        (b) => b.clientId === cid && (b.status === 'ACTIVE' || b.status === 'CHECKED_IN'),
      ),
      myStandbyRequests: state.standbyRequests.filter(
        (r) => r.clientId === cid && (r.status === 'WAITING' || r.status === 'OFFERED'),
      ),
      myOffers: state.swapOffers.filter(
        (o) =>
          (o.flexClientId === cid || o.standbyClientId === cid) &&
          (o.status === 'PENDING' || nowMs - o.updatedAtMs < 90_000),
      ),
    };
  }

  return {
    version: state.version,
    serverNowMs: nowMs,
    festivalClockMinutes: state.festivalClockMinutes,
    venues: state.venues,
    occupiedSlotIds,
    lockedSwapSlotIds,
    myRoutes: [],
    mySlotBookings: [],
    myStandbyRequests: [],
    myOffers: [],
  };
}
