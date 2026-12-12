import { useEffect, useState } from 'react';
import {
  createColdStartVenues,
  type LiveVenue,
  type LiveVenuesSnapshot,
  type VenuePatchPayload,
} from '@/data/mockVenues';

interface StoreState {
  venues: LiveVenue[];
  version: number;
  connected: boolean;
  hydrated: boolean;
  error: string | null;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let storeState: StoreState = {
  venues: createColdStartVenues(),
  version: 0,
  connected: false,
  hydrated: false,
  error: null,
};

let eventSource: EventSource | null = null;
let pollTimer: number | null = null;
let broadcastChannel: BroadcastChannel | null = null;
let lastReceivedMs = 0;
let activeSubscribers = 0;
let transportMode: 'unknown' | 'sse' | 'poll' = 'unknown';
let onVisibilityOrFocus: (() => void) | null = null;

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function closeEventSource(): void {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

function applySnapshot(
  snapshot: LiveVenuesSnapshot,
  broadcastLocal = false,
  markConnected = false,
): void {
  if (!snapshot || !Array.isArray(snapshot.venues)) return;
  // Accept newer version or version reset (e.g. server restart)
  if (
    storeState.hydrated &&
    snapshot.version < storeState.version &&
    snapshot.serverNowMs < lastReceivedMs
  ) {
    if (markConnected && !storeState.connected) {
      storeState = { ...storeState, connected: true, error: null };
      notify();
    }
    return;
  }
  lastReceivedMs = Date.now();
  storeState = {
    ...storeState,
    venues: snapshot.venues,
    version: snapshot.version,
    connected: markConnected ? true : storeState.connected,
    hydrated: true,
    error: null,
  };
  notify();

  if (broadcastLocal && broadcastChannel) {
    try {
      broadcastChannel.postMessage({ type: 'VENUES_SNAPSHOT', snapshot });
    } catch {
      // Ignore broadcast channel errors
    }
  }
}

function ensureEventSource(): void {
  if (
    typeof window === 'undefined' ||
    typeof EventSource === 'undefined' ||
    activeSubscribers === 0 ||
    transportMode === 'poll' ||
    eventSource
  ) {
    return;
  }

  const es = new EventSource('/api/venues/stream');
  eventSource = es;

  const handleFrame = (ev: MessageEvent<string>) => {
    if (!ev.data) return;
    try {
      const parsed = JSON.parse(ev.data) as LiveVenuesSnapshot;
      if (parsed && Array.isArray(parsed.venues)) {
        applySnapshot(parsed, false, true);
      }
    } catch {
      // Ignore heartbeat/non-JSON frames
    }
  };

  es.onopen = () => {
    storeState = { ...storeState, connected: true, error: null };
    notify();
  };
  es.addEventListener('venues', handleFrame as EventListener);
  es.onmessage = handleFrame;
  es.onerror = () => {
    if (transportMode === 'poll') {
      closeEventSource();
      return;
    }
    storeState = { ...storeState, connected: false };
    notify();
  };
}

async function fetchSnapshotNow(): Promise<void> {
  try {
    const res = await fetch('/api/venues', {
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
      transportMode = 'poll';
      closeEventSource();
    } else if (transportMode === 'unknown') {
      transportMode = 'sse';
      ensureEventSource();
    }

    applySnapshot(data, false, true);
  } catch (err) {
    const sseOpen =
      eventSource !== null && eventSource.readyState === EventSource.OPEN;
    storeState = {
      ...storeState,
      connected: sseOpen,
      error:
        err instanceof Error
          ? err.message
          : 'Eroare la sincronizarea datelor live.',
    };
    notify();
  }
}

function startTransport(): void {
  if (typeof window === 'undefined') return;
  void fetchSnapshotNow();

  if (!broadcastChannel && 'BroadcastChannel' in window) {
    try {
      broadcastChannel = new BroadcastChannel('setroute_live_venues_v1');
      broadcastChannel.onmessage = (ev) => {
        const msg = ev.data as {
          type?: string;
          snapshot?: LiveVenuesSnapshot;
        };
        if (msg?.type === 'VENUES_SNAPSHOT' && msg.snapshot) {
          applySnapshot(msg.snapshot, false, true);
        }
      };
    } catch {
      broadcastChannel = null;
    }
  }

  // Resilient 2-second poll so rankings & search stay live on Vercel serverless and behind proxies
  if (pollTimer === null) {
    pollTimer = window.setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      if (Date.now() - lastReceivedMs >= 1800) {
        void fetchSnapshotNow();
      }
    }, 2000);
  }

  if (!onVisibilityOrFocus) {
    onVisibilityOrFocus = () => {
      if (
        typeof document === 'undefined' ||
        document.visibilityState === 'visible'
      ) {
        void fetchSnapshotNow();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
  }
}

function stopTransport(): void {
  closeEventSource();
  transportMode = 'unknown';
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
  if (broadcastChannel) {
    broadcastChannel.close();
    broadcastChannel = null;
  }
  if (onVisibilityOrFocus) {
    document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    window.removeEventListener('focus', onVisibilityOrFocus);
    onVisibilityOrFocus = null;
  }
}

export function useLiveVenues(): StoreState & { refresh: () => Promise<void> } {
  const [state, setState] = useState<StoreState>(storeState);

  useEffect(() => {
    const listener = () => setState(storeState);
    listeners.add(listener);
    activeSubscribers += 1;

    if (activeSubscribers === 1) {
      startTransport();
    } else {
      setState(storeState);
    }

    return () => {
      listeners.delete(listener);
      activeSubscribers = Math.max(0, activeSubscribers - 1);
      if (activeSubscribers === 0) {
        stopTransport();
      }
    };
  }, []);

  return {
    ...state,
    refresh: fetchSnapshotNow,
  };
}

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
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error || `Actualizarea a eșuat (${res.status})`);
  }
  const data = (await res.json()) as {
    venue: LiveVenue;
    snapshot: LiveVenuesSnapshot;
  };
  applySnapshot(data.snapshot, true, true);
  return data;
}

export async function joinVenueQueue(
  venueId: string,
  groupSize: number,
): Promise<{ venue: LiveVenue; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(
    `/api/venues/${encodeURIComponent(venueId)}/join-queue`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ groupSize }),
    },
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error || `Nu s-a putut actualiza coada (${res.status})`);
  }
  const data = (await res.json()) as {
    venue: LiveVenue;
    snapshot: LiveVenuesSnapshot;
  };
  applySnapshot(data.snapshot, true, true);
  return data;
}

export async function leaveVenueQueue(
  venueId: string,
  groupSize: number,
): Promise<{ venue: LiveVenue; snapshot: LiveVenuesSnapshot }> {
  const res = await fetch(
    `/api/venues/${encodeURIComponent(venueId)}/leave-queue`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ groupSize }),
    },
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error || `Nu s-a putut anula coada (${res.status})`);
  }
  const data = (await res.json()) as {
    venue: LiveVenue;
    snapshot: LiveVenuesSnapshot;
  };
  applySnapshot(data.snapshot, true, true);
  return data;
}

export async function resetAllLiveVenues(): Promise<LiveVenuesSnapshot> {
  const res = await fetch('/api/venues/reset-all', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Resetarea a eșuat (${res.status})`);
  }
  const snapshot = (await res.json()) as LiveVenuesSnapshot;
  applySnapshot(snapshot, true, true);
  return snapshot;
}
