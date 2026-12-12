import {
  createColdStartVenues,
  DEFAULT_FESTIVAL_CLOCK_MINUTES,
  type LiveVenue,
  type LiveVenuesSnapshot,
  type VenuePatchPayload,
} from '../data/mockVenues.js';

export function clampInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

export function clampGroupSize(value: unknown): number {
  return clampInt(value, 1, 1, 20);
}

export function applyVenuePatch(
  prev: LiveVenue,
  patch: VenuePatchPayload,
  nowMs = Date.now(),
): LiveVenue {
  const nextCapacity =
    patch.batchCapacity !== undefined
      ? clampInt(patch.batchCapacity, prev.batchCapacity, 1, 60)
      : prev.batchCapacity;
  const nextAvailable =
    patch.availableSpotsNow !== undefined
      ? clampInt(patch.availableSpotsNow, prev.availableSpotsNow, 0, nextCapacity)
      : Math.min(prev.availableSpotsNow, nextCapacity);
  const nextSlotCapacity =
    patch.slotCapacity !== undefined
      ? clampInt(patch.slotCapacity, prev.slotCapacity, 1, 60)
      : prev.slotCapacity;
  const nextSlotDuration =
    patch.slotDurationMinutes !== undefined
      ? clampInt(patch.slotDurationMinutes, prev.slotDurationMinutes, 5, 90)
      : prev.slotDurationMinutes;

  return {
    ...prev,
    isLive: patch.isLive !== undefined ? Boolean(patch.isLive) : prev.isLive,
    serviceMode:
      patch.serviceMode === 'PARALLEL_STATIONS' ||
      patch.serviceMode === 'BATCH_SESSION' ||
      patch.serviceMode === 'TIME_SLOTS'
        ? patch.serviceMode
        : prev.serviceMode,
    activeStations:
      patch.activeStations !== undefined
        ? clampInt(patch.activeStations, prev.activeStations, 1, 40)
        : prev.activeStations,
    groupOrderTogether:
      patch.groupOrderTogether !== undefined
        ? Boolean(patch.groupOrderTogether)
        : prev.groupOrderTogether,
    batchCapacity: nextCapacity,
    availableSpotsNow: nextAvailable,
    slotCapacity: nextSlotCapacity,
    slotDurationMinutes: nextSlotDuration,
    physicalQueue:
      patch.physicalQueue !== undefined
        ? clampInt(patch.physicalQueue, prev.physicalQueue, 0, 500)
        : prev.physicalQueue,
    virtualQueue:
      patch.virtualQueue !== undefined
        ? clampInt(patch.virtualQueue, prev.virtualQueue, 0, 500)
        : prev.virtualQueue,
    serviceMinutes:
      patch.serviceMinutes !== undefined
        ? clampInt(patch.serviceMinutes, prev.serviceMinutes, 1, 90)
        : prev.serviceMinutes,
    dwellMinutes:
      patch.dwellMinutes !== undefined
        ? clampInt(patch.dwellMinutes, prev.dwellMinutes, 0, 120)
        : prev.dwellMinutes,
    updatedAtMs: nowMs,
  };
}

export function applyQueueJoin(
  prev: LiveVenue,
  groupSize: unknown,
  nowMs = Date.now(),
): LiveVenue {
  const delta = clampGroupSize(groupSize);
  return {
    ...prev,
    virtualQueue: Math.min(500, prev.virtualQueue + delta),
    updatedAtMs: nowMs,
  };
}

export function applyQueueLeave(
  prev: LiveVenue,
  groupSize: unknown,
  nowMs = Date.now(),
): LiveVenue {
  const delta = clampGroupSize(groupSize);
  return {
    ...prev,
    virtualQueue: Math.max(0, prev.virtualQueue - delta),
    updatedAtMs: nowMs,
  };
}

export function createColdStartSnapshot(
  version = 1,
  nowMs = Date.now(),
): LiveVenuesSnapshot {
  return {
    version,
    serverNowMs: nowMs,
    festivalClockMinutes: DEFAULT_FESTIVAL_CLOCK_MINUTES,
    venues: createColdStartVenues(nowMs),
    occupiedSlotIds: [],
    lockedSwapSlotIds: [],
    myRoutes: [],
    mySlotBookings: [],
    myStandbyRequests: [],
    myOffers: [],
  };
}

export function parseStoredVenue(raw: unknown): LiveVenue | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as Partial<LiveVenue>;
      return parsed && typeof parsed.id === 'string' ? (parsed as LiveVenue) : null;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object' && typeof (raw as Partial<LiveVenue>).id === 'string') {
    return raw as LiveVenue;
  }
  return null;
}

export function buildOrderedVenuesFromHash(
  rawHash: Record<string, unknown> | null | undefined,
  nowMs = Date.now(),
): LiveVenue[] {
  const defaults = createColdStartVenues(nowMs);
  if (!rawHash) return defaults;
  return defaults.map((seed) => {
    const parsed = parseStoredVenue(rawHash[seed.id]);
    if (!parsed) return seed;
    return {
      ...seed,
      ...parsed,
      id: seed.id,
      coords: seed.coords,
      category: seed.category,
      name: seed.name,
      tagline: seed.tagline,
      passPrefix: seed.passPrefix,
      widthPx: seed.widthPx,
      depthPx: seed.depthPx,
      heightPx: seed.heightPx,
      slots: Array.isArray(parsed.slots) ? parsed.slots : seed.slots,
      kpis: parsed.kpis
        ? {
            verifiedAttendance: Number(parsed.kpis.verifiedAttendance) || 0,
            standbySwapRecovered: Number(parsed.kpis.standbySwapRecovered) || 0,
            duplicateScansBlocked: Number(parsed.kpis.duplicateScansBlocked) || 0,
          }
        : seed.kpis,
    };
  });
}
