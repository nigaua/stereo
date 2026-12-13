import { useEffect, useMemo, useState } from 'react';
import type { FestivalStage } from '@/data/mockLineup';
import {
  createColdStartVenues,
  DEFAULT_FESTIVAL_CLOCK_MINUTES,
  type ActiveRoute,
  type FestivalZoneId,
  type LiveVenue,
  type LiveVenuesSnapshot,
  type SlotBooking,
  type SlotStandbyRequest,
  type SwapOffer,
  type VenuePatchPayload,
  type VenueTimeSlot,
} from '@/data/mockVenues';

export interface LiveStoreState {
  venues: LiveVenue[];
  festivalClockMinutes: number;
  occupiedSlotIds: string[];
  lockedSwapSlotIds: string[];
  myRoutes: ActiveRoute[];
  mySlotBookings: SlotBooking[];
  myStandbyRequests: SlotStandbyRequest[];
  myOffers: SwapOffer[];
  staffRoutes: ActiveRoute[];
  staffSlotBookings: SlotBooking[];
  staffStandbyRequests: SlotStandbyRequest[];
  staffSwapOffers: SwapOffer[];
  version: number;
  connected: boolean;
  hydrated: boolean;
  error: string | null;
}

export interface UseLiveVenuesOptions {
  role?: 'client' | 'staff';
  clientId?: string;
}

interface ScopedTransport {
  scopeKey: string;
  queryString: string;
  state: LiveStoreState;
  listeners: Set<() => void>;
  eventSource: EventSource | null;
  pollTimer: number | null;
  broadcastChannel: BroadcastChannel | null;
  lastReceivedMs: number;
  transportMode: 'unknown' | 'sse' | 'poll';
  onVisibilityOrFocus: (() => void) | null;
}

const stores = new Map<string, ScopedTransport>();

function makeInitialState(): LiveStoreState {
  return {
    venues: createColdStartVenues(),
    festivalClockMinutes: DEFAULT_FESTIVAL_CLOCK_MINUTES,
    occupiedSlotIds: [],
    lockedSwapSlotIds: [],
    myRoutes: [],
    mySlotBookings: [],
    myStandbyRequests: [],
    myOffers: [],
    staffRoutes: [],
    staffSlotBookings: [],
    staffStandbyRequests: [],
    staffSwapOffers: [],
    version: 0,
    connected: false,
    hydrated: false,
    error: null,
  };
}

function computeScopeMeta(options?: UseLiveVenuesOptions): {
  scopeKey: string;
  queryString: string;
} {
  if (options?.role === 'staff') {
    return { scopeKey: 'staff', queryString: '?role=staff' };
  }
  const cid = options?.clientId?.trim();
  if (cid) {
    return {
      scopeKey: `client:${cid}`,
      queryString: `?clientId=${encodeURIComponent(cid)}`,
    };
  }
  return { scopeKey: 'public', queryString: '' };
}

function getOrCreateTransport(scopeKey: string, queryString: string): ScopedTransport {
  const existing = stores.get(scopeKey);
  if (existing) return existing;
  const created: ScopedTransport = {
    scopeKey,
    queryString,
    state: makeInitialState(),
    listeners: new Set(),
    eventSource: null,
    pollTimer: null,
    broadcastChannel: null,
    lastReceivedMs: 0,
    transportMode: 'unknown',
    onVisibilityOrFocus: null,
  };
  stores.set(scopeKey, created);
  return created;
}

function notifyStore(store: ScopedTransport): void {
  for (const listener of store.listeners) {
    listener();
  }
}

function closeEventSource(store: ScopedTransport): void {
  if (store.eventSource) {
    store.eventSource.close();
    store.eventSource = null;
  }
}

function applySnapshotToStore(
  store: ScopedTransport,
  snapshot: LiveVenuesSnapshot | undefined,
  broadcastBump = false,
  markConnected = false,
): void {
  if (!snapshot || !Array.isArray(snapshot.venues)) return;
  if (
    store.state.hydrated &&
    snapshot.version < store.state.version &&
    snapshot.serverNowMs < store.lastReceivedMs
  ) {
    if (markConnected && !store.state.connected) {
      store.state = { ...store.state, connected: true, error: null };
      notifyStore(store);
    }
    return;
  }

  store.lastReceivedMs = Date.now();
  store.state = {
    ...store.state,
    venues: snapshot.venues,
    festivalClockMinutes:
      typeof snapshot.festivalClockMinutes === 'number'
        ? snapshot.festivalClockMinutes
        : DEFAULT_FESTIVAL_CLOCK_MINUTES,
    occupiedSlotIds: Array.isArray(snapshot.occupiedSlotIds)
      ? snapshot.occupiedSlotIds
      : [],
    lockedSwapSlotIds: Array.isArray(snapshot.lockedSwapSlotIds)
      ? snapshot.lockedSwapSlotIds
      : [],
    myRoutes: Array.isArray(snapshot.myRoutes) ? snapshot.myRoutes : [],
    mySlotBookings: Array.isArray(snapshot.mySlotBookings)
      ? snapshot.mySlotBookings
      : [],
    myStandbyRequests: Array.isArray(snapshot.myStandbyRequests)
      ? snapshot.myStandbyRequests
      : [],
    myOffers: Array.isArray(snapshot.myOffers) ? snapshot.myOffers : [],
    staffRoutes: Array.isArray(snapshot.staffRoutes) ? snapshot.staffRoutes : [],
    staffSlotBookings: Array.isArray(snapshot.staffSlotBookings)
      ? snapshot.staffSlotBookings
      : [],
    staffStandbyRequests: Array.isArray(snapshot.staffStandbyRequests)
      ? snapshot.staffStandbyRequests
      : [],
    staffSwapOffers: Array.isArray(snapshot.staffSwapOffers)
      ? snapshot.staffSwapOffers
      : [],
    version: snapshot.version,
    connected: markConnected ? true : store.state.connected,
    hydrated: true,
    error: null,
  };
  notifyStore(store);

  if (broadcastBump && store.broadcastChannel) {
    try {
      // Broadcast ONLY version bump (never another client's private snapshot!)
      store.broadcastChannel.postMessage({
        type: 'VERSION_BUMP',
        version: snapshot.version,
      });
    } catch {
      // Ignore broadcast channel errors
    }
  }
}

function ensureEventSource(store: ScopedTransport): void {
  if (
    typeof window === 'undefined' ||
    typeof EventSource === 'undefined' ||
    store.listeners.size === 0 ||
    store.transportMode === 'poll' ||
    store.eventSource
  ) {
    return;
  }

  const es = new EventSource(`/api/venues/stream${store.queryString}`);
  store.eventSource = es;

  const handleFrame = (ev: MessageEvent<string>) => {
    if (!ev.data) return;
    try {
      const parsed = JSON.parse(ev.data) as LiveVenuesSnapshot;
      if (parsed && Array.isArray(parsed.venues)) {
        applySnapshotToStore(store, parsed, false, true);
      }
    } catch {
      // Ignore heartbeat / non-JSON frames
    }
  };

  es.onopen = () => {
    store.state = { ...store.state, connected: true, error: null };
    notifyStore(store);
  };
  es.addEventListener('venues', handleFrame as EventListener);
  es.onmessage = handleFrame;
  es.onerror = () => {
    if (store.transportMode === 'poll') {
      closeEventSource(store);
      return;
    }
    store.state = { ...store.state, connected: false };
    notifyStore(store);
  };
}

async function fetchSnapshotNow(store: ScopedTransport): Promise<void> {
  try {
    const res = await fetch(`/api/venues${store.queryString}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const realtimeMode = res.headers.get('X-SetRoute-Realtime');
    const data = (await res.json()) as LiveVenuesSnapshot;

    if (realtimeMode === 'poll') {
      store.transportMode = 'poll';
      closeEventSource(store);
    } else if (store.transportMode === 'unknown') {
      store.transportMode = 'sse';
      ensureEventSource(store);
    }

    applySnapshotToStore(store, data, false, true);
  } catch (err) {
    const sseOpen =
      store.eventSource !== null &&
      store.eventSource.readyState === EventSource.OPEN;
    store.state = {
      ...store.state,
      connected: sseOpen,
      error:
        err instanceof Error
          ? err.message
          : 'Eroare la sincronizarea datelor live.',
    };
    notifyStore(store);
  }
}

function startTransport(store: ScopedTransport): void {
  if (typeof window === 'undefined') return;
  void fetchSnapshotNow(store);

  if (!store.broadcastChannel && 'BroadcastChannel' in window) {
    try {
      store.broadcastChannel = new BroadcastChannel('setroute_live_state_v2');
      store.broadcastChannel.onmessage = (ev) => {
        const msg = ev.data as { type?: string; version?: number };
        if (
          msg?.type === 'VERSION_BUMP' &&
          typeof msg.version === 'number' &&
          msg.version > store.state.version
        ) {
          void fetchSnapshotNow(store);
        }
      };
    } catch {
      store.broadcastChannel = null;
    }
  }

  if (store.pollTimer === null) {
    store.pollTimer = window.setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      if (Date.now() - store.lastReceivedMs >= 1800) {
        void fetchSnapshotNow(store);
      }
    }, 2000);
  }

  if (!store.onVisibilityOrFocus) {
    store.onVisibilityOrFocus = () => {
      if (
        typeof document === 'undefined' ||
        document.visibilityState === 'visible'
      ) {
        void fetchSnapshotNow(store);
      }
    };
    document.addEventListener('visibilitychange', store.onVisibilityOrFocus);
    window.addEventListener('focus', store.onVisibilityOrFocus);
  }
}

function stopTransport(store: ScopedTransport): void {
  closeEventSource(store);
  store.transportMode = 'unknown';
  if (store.pollTimer !== null) {
    window.clearInterval(store.pollTimer);
    store.pollTimer = null;
  }
  if (store.broadcastChannel) {
    store.broadcastChannel.close();
    store.broadcastChannel = null;
  }
  if (store.onVisibilityOrFocus) {
    document.removeEventListener('visibilitychange', store.onVisibilityOrFocus);
    window.removeEventListener('focus', store.onVisibilityOrFocus);
    store.onVisibilityOrFocus = null;
  }
}

function applyMutationSnapshot(
  scopeKey: string,
  snapshot: LiveVenuesSnapshot | undefined,
): void {
  if (!snapshot) return;
  const target = stores.get(scopeKey);
  if (target) {
    applySnapshotToStore(target, snapshot, true, true);
  }
  // Notify any other active scope in the same tab to re-fetch its own projection
  for (const [key, store] of stores.entries()) {
    if (key !== scopeKey && store.listeners.size > 0) {
      void fetchSnapshotNow(store);
    }
  }
}

export function useLiveVenues(
  options?: UseLiveVenuesOptions,
): LiveStoreState & { refresh: () => Promise<void> } {
  const { scopeKey, queryString } = useMemo(
    () => computeScopeMeta(options),
    [options?.role, options?.clientId],
  );

  const [state, setState] = useState<LiveStoreState>(
    () => getOrCreateTransport(scopeKey, queryString).state,
  );

  useEffect(() => {
    const store = getOrCreateTransport(scopeKey, queryString);
    const listener = () => setState(store.state);
    store.listeners.add(listener);

    if (store.listeners.size === 1) {
      startTransport(store);
    } else {
      setState(store.state);
    }

    return () => {
      store.listeners.delete(listener);
      if (store.listeners.size === 0) {
        stopTransport(store);
      }
    };
  }, [scopeKey, queryString]);

  return {
    ...state,
    refresh: () => fetchSnapshotNow(getOrCreateTransport(scopeKey, queryString)),
  };
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  const err = (await res.json().catch(() => null)) as { error?: string } | null;
  return err?.error || `${fallback} (${res.status})`;
}

// --- Staff & Venue Operations ---

export async function patchLiveVenue(
  venueId: string,
  patch: VenuePatchPayload,
): Promise<{ venue: LiveVenue; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(`/api/venues/${encodeURIComponent(venueId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Actualizarea a eșuat'));
  }
  const data = (await res.json()) as {
    venue: LiveVenue;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot('staff', data.snapshot);
  return data;
}

export async function resetAllLiveVenues(): Promise<LiveVenuesSnapshot> {
  const res = await fetch('/api/venues/reset-all', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Resetarea a eșuat'));
  }
  const snapshot = (await res.json()) as LiveVenuesSnapshot;
  applyMutationSnapshot('staff', snapshot);
  return snapshot;
}

export async function addVenueSlot(
  venueId: string,
  payload: { startHHMM: string; capacity?: number; durationMinutes?: number },
): Promise<{ slot: VenueTimeSlot; venue: LiveVenue; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(`/api/venues/${encodeURIComponent(venueId)}/slots`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Nu s-a putut adăuga slotul'));
  }
  const data = (await res.json()) as {
    slot: VenueTimeSlot;
    venue: LiveVenue;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot('staff', data.snapshot);
  return data;
}

export async function deleteVenueSlot(
  venueId: string,
  slotId: string,
): Promise<{ venue: LiveVenue; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(
    `/api/venues/${encodeURIComponent(venueId)}/slots/${encodeURIComponent(slotId)}`,
    {
      method: 'DELETE',
      headers: { Accept: 'application/json' },
    },
  );
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Nu s-a putut șterge slotul'));
  }
  const data = (await res.json()) as {
    venue: LiveVenue;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot('staff', data.snapshot);
  return data;
}

export async function occupySlotWalkIn(
  venueId: string,
  slotId: string,
  groupSize: number,
): Promise<{ booking: SlotBooking; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(
    `/api/venues/${encodeURIComponent(venueId)}/slots/${encodeURIComponent(slotId)}/walk-in`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ groupSize }),
    },
  );
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Nu s-a putut înregistra walk-in'));
  }
  const data = (await res.json()) as {
    booking: SlotBooking;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot('staff', data.snapshot);
  return data;
}

// --- Continuous Multi-Stop Routes & Smart Rerouting ---

export async function createActiveRoute(payload: {
  clientId: string;
  groupSize: number;
  stopVenueIds: string[];
  originId: FestivalZoneId;
  nextStage: FestivalStage | null;
  usableBudgetMinutes: number | null;
  windowId?: string | null;
  windowStartHHMM?: string | null;
  targetArrivalHHMM?: string | null;
}): Promise<{ route: ActiveRoute; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch('/api/routes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Nu s-a putut porni ruta'));
  }
  const data = (await res.json()) as {
    route: ActiveRoute;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot(`client:${payload.clientId}`, data.snapshot);
  return data;
}

export async function rerouteActiveRoute(
  passCode: string,
  payload: { clientId: string; oldVenueId: string; newVenueId: string },
): Promise<{ route: ActiveRoute; oldPassCode: string; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(`/api/routes/${encodeURIComponent(passCode)}/reroute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Rerutarea a eșuat'));
  }
  const data = (await res.json()) as {
    route: ActiveRoute;
    oldPassCode: string;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot(`client:${payload.clientId}`, data.snapshot);
  return data;
}

export async function cancelActiveRoute(
  passCode: string,
  clientId: string,
): Promise<{ route: ActiveRoute; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(`/api/routes/${encodeURIComponent(passCode)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ clientId }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Anularea rutei a eșuat'));
  }
  const data = (await res.json()) as {
    route: ActiveRoute;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot(`client:${clientId}`, data.snapshot);
  return data;
}

// --- Slotted Bookings, Standby & Organic 1-Hop Swaps ---

export async function bookSlotDirect(payload: {
  clientId: string;
  venueId: string;
  slotId: string;
  groupSize: number;
  currentZone: FestivalZoneId;
  availableFromMinutes: number;
  nextStage: FestivalStage | null;
  targetStageArrivalMinutes: number | null;
  openToEarlier: boolean;
}): Promise<{ booking: SlotBooking; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch('/api/slots/book', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Rezervarea a eșuat'));
  }
  const data = (await res.json()) as {
    booking: SlotBooking;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot(`client:${payload.clientId}`, data.snapshot);
  return data;
}

export async function updateSlotBooking(
  bookingId: string,
  payload: {
    clientId: string;
    openToEarlier?: boolean;
    currentZone?: FestivalZoneId;
  },
): Promise<{ booking: SlotBooking; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(`/api/slots/bookings/${encodeURIComponent(bookingId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Actualizarea biletului a eșuat'));
  }
  const data = (await res.json()) as {
    booking: SlotBooking;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot(`client:${payload.clientId}`, data.snapshot);
  return data;
}

export async function cancelSlotBooking(
  bookingId: string,
  actor: { role: 'staff' } | { role: 'client'; clientId: string },
): Promise<{ booking: SlotBooking; triggeredOffers: SwapOffer[]; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(
    `/api/slots/bookings/${encodeURIComponent(bookingId)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(
        actor.role === 'staff'
          ? { role: 'staff' }
          : { clientId: actor.clientId },
      ),
    },
  );
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Anularea rezervării a eșuat'));
  }
  const data = (await res.json()) as {
    booking: SlotBooking;
    triggeredOffers: SwapOffer[];
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot(
    actor.role === 'staff' ? 'staff' : `client:${actor.clientId}`,
    data.snapshot,
  );
  return data;
}

export async function joinSlotStandby(payload: {
  clientId: string;
  venueId: string;
  groupSize: number;
  originZone: FestivalZoneId;
  availableFromMinutes: number;
  nextStage: FestivalStage | null;
  targetStageArrivalMinutes: number | null;
  compatibleSlotIds?: string[];
}): Promise<{
  standbyRequest: SlotStandbyRequest;
  triggeredOffers: SwapOffer[];
  snapshot: LiveVenuesSnapshot;
}> {
  const res = await fetch('/api/slots/standby', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Înscrierea în Standby a eșuat'));
  }
  const data = (await res.json()) as {
    standbyRequest: SlotStandbyRequest;
    triggeredOffers: SwapOffer[];
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot(`client:${payload.clientId}`, data.snapshot);
  return data;
}

export async function cancelSlotStandby(
  requestId: string,
  clientId: string,
): Promise<{ standbyRequest: SlotStandbyRequest; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(
    `/api/slots/standby/${encodeURIComponent(requestId)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ clientId }),
    },
  );
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Retragerea din Standby a eșuat'));
  }
  const data = (await res.json()) as {
    standbyRequest: SlotStandbyRequest;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot(`client:${clientId}`, data.snapshot);
  return data;
}

export async function respondToSwapOffer(
  offerId: string,
  payload: { clientId: string; accept: boolean },
): Promise<{
  offer: SwapOffer;
  committed: boolean;
  messageRo: string;
  newBooking?: SlotBooking;
  snapshot: LiveVenuesSnapshot;
}> {
  const res = await fetch(`/api/swaps/${encodeURIComponent(offerId)}/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Răspunsul la ofertă a eșuat'));
  }
  const data = (await res.json()) as {
    offer: SwapOffer;
    committed: boolean;
    messageRo: string;
    newBooking?: SlotBooking;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot(`client:${payload.clientId}`, data.snapshot);
  return data;
}

// --- Unified Verified Check-in & Anti-Duplicate ---

export interface CheckInApiResult {
  ok: boolean;
  status: number;
  kind?: 'ROUTE' | 'SLOT_BOOKING';
  passCode?: string;
  bookedSize?: number;
  presentCount?: number;
  messageRo?: string;
  error?: string;
  snapshot?: LiveVenuesSnapshot;
}

export async function verifyCheckIn(payload: {
  venueId: string;
  passCode: string;
  presentCount?: number;
}): Promise<CheckInApiResult> {
  const res = await fetch('/api/checkin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    kind?: 'ROUTE' | 'SLOT_BOOKING';
    passCode?: string;
    bookedSize?: number;
    presentCount?: number;
    messageRo?: string;
    error?: string;
    snapshot?: LiveVenuesSnapshot;
  };

  if (data.snapshot) {
    applyMutationSnapshot('staff', data.snapshot);
  }

  return {
    ok: res.ok,
    status: res.status,
    ...data,
  };
}

// Legacy exports kept for backwards compatibility
export async function joinVenueQueue(
  venueId: string,
  groupSize: number,
): Promise<{ venue: LiveVenue; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(`/api/venues/${encodeURIComponent(venueId)}/join-queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ groupSize }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Nu s-a putut actualiza coada'));
  }
  const data = (await res.json()) as {
    venue: LiveVenue;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot('public', data.snapshot);
  return data;
}

export async function leaveVenueQueue(
  venueId: string,
  groupSize: number,
): Promise<{ venue: LiveVenue; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(`/api/venues/${encodeURIComponent(venueId)}/leave-queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ groupSize }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Nu s-a putut anula coada'));
  }
  const data = (await res.json()) as {
    venue: LiveVenue;
    snapshot: LiveVenuesSnapshot;
  };
  applyMutationSnapshot('public', data.snapshot);
  return data;
}
