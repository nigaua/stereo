import { useSyncExternalStore } from 'react';
import { INITIAL_MOCK_VENUES, type VenueItem } from '@/data/mockVenues';

const TELEMETRY_STORAGE_KEY = 'setroute_nibiru_venue_telemetry_v1';

interface StoredTelemetryPatch {
  peopleInQueue: number;
  throughputPerMin: number;
}

type Listener = () => void;

const listeners = new Set<Listener>();

function buildInitialVenues(): VenueItem[] {
  const base = INITIAL_MOCK_VENUES.map((v) => ({ ...v }));
  if (typeof window === 'undefined') return base;

  try {
    const raw = window.localStorage.getItem(TELEMETRY_STORAGE_KEY);
    if (!raw) return base;
    const overrides = JSON.parse(raw) as Record<string, StoredTelemetryPatch>;
    return base.map((venue) => {
      const patch = overrides[venue.id];
      if (!patch) return venue;
      return {
        ...venue,
        peopleInQueue: Math.max(0, Math.round(patch.peopleInQueue)),
        throughputPerMin: Math.max(0.1, Number(patch.throughputPerMin)),
      };
    });
  } catch {
    return base;
  }
}

let currentVenues: VenueItem[] = buildInitialVenues();

function persistOverrides(venues: VenueItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: Record<string, StoredTelemetryPatch> = {};
    for (const v of venues) {
      payload[v.id] = {
        peopleInQueue: v.peopleInQueue,
        throughputPerMin: v.throughputPerMin,
      };
    }
    window.localStorage.setItem(TELEMETRY_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (ev) => {
    if (ev.key === TELEMETRY_STORAGE_KEY) {
      currentVenues = buildInitialVenues();
      emit();
    }
  });
}

export function getVenueTelemetrySnapshot(): VenueItem[] {
  return currentVenues;
}

export function subscribeVenueTelemetry(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Updates live queue telemetry for a single venue.
 * Structured cleanly so Step 3's Staff Dashboard can mutate queue counts in real time.
 */
export function updateVenueTelemetry(
  venueId: string,
  patch: Partial<Pick<VenueItem, 'peopleInQueue' | 'throughputPerMin'>>,
): void {
  currentVenues = currentVenues.map((venue) => {
    if (venue.id !== venueId) return venue;
    return {
      ...venue,
      peopleInQueue:
        patch.peopleInQueue !== undefined
          ? Math.max(0, Math.round(patch.peopleInQueue))
          : venue.peopleInQueue,
      throughputPerMin:
        patch.throughputPerMin !== undefined
          ? Math.max(0.1, Number(patch.throughputPerMin))
          : venue.throughputPerMin,
    };
  });
  persistOverrides(currentVenues);
  emit();
}

export function resetVenueTelemetry(): void {
  currentVenues = INITIAL_MOCK_VENUES.map((v) => ({ ...v }));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(TELEMETRY_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  emit();
}

export function useVenueTelemetry(): VenueItem[] {
  return useSyncExternalStore(
    subscribeVenueTelemetry,
    getVenueTelemetrySnapshot,
    getVenueTelemetrySnapshot,
  );
}
