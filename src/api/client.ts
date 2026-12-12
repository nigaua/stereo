import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BookingRecord,
  CheckInResponse,
  FestivalSnapshot,
  FestivalZone,
  GroupPlanInput,
  ParsePlanResponse,
  PassDetailResponse,
  SessionEvaluation,
  StandbyRequestRecord,
  SwapOfferRecord,
} from '../shared/types';

export const ROLE_SEED_STORAGE_KEY = 'setroute_role_seed';
export const STANDBY_ID_STORAGE_KEY = 'setroute_standby_id';
export const LAST_RESET_EPOCH_KEY = 'setroute_last_reset_epoch';

const SNAPSHOT_BUS_CHANNEL = 'setroute_snapshot_bus';
const FALLBACK_POLL_INTERVAL_MS = 1500;

export function navigateTo(path: string, options?: { replace?: boolean }): void {
  if (typeof window === 'undefined') return;
  if (options?.replace) {
    window.history.replaceState(null, '', path);
  } else {
    window.history.pushState(null, '', path);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function readStoredResetEpoch(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(LAST_RESET_EPOCH_KEY);
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredResetEpoch(epoch: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(LAST_RESET_EPOCH_KEY, String(epoch));
  } catch {
    // Ignore storage quota/security errors
  }
}

interface SnapshotSubscriber {
  onStoreChange: () => void;
  getOnResetEpochChange: () =>
    | ((newEpoch: number, snapshot: FestivalSnapshot) => void)
    | undefined;
}

let storeSnapshot: FestivalSnapshot | null = null;
let storeConnected = false;
let storeError: string | null = null;
let lastReceivedAtMs = 0;
let knownResetEpoch: number | null = readStoredResetEpoch();

const subscribers = new Set<SnapshotSubscriber>();
let sharedEventSource: EventSource | null = null;
let sharedBroadcastChannel: BroadcastChannel | null = null;
let fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
let teardownTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightRefresh: Promise<void> | null = null;

function notifySubscribers(): void {
  for (const sub of Array.from(subscribers)) {
    sub.onStoreChange();
  }
}

export function publishSnapshot(
  next: FestivalSnapshot,
  broadcastCrossTab: boolean = false,
): void {
  if (!next || typeof next.festivalClock !== 'number') return;

  if (storeSnapshot !== null) {
    if (next.resetEpoch < storeSnapshot.resetEpoch) {
      return;
    }
    if (
      next.resetEpoch === storeSnapshot.resetEpoch &&
      typeof next.serverNowMs === 'number' &&
      typeof storeSnapshot.serverNowMs === 'number' &&
      next.serverNowMs < storeSnapshot.serverNowMs
    ) {
      return;
    }
  }

  const prevEpoch =
    knownResetEpoch !== null ? knownResetEpoch : readStoredResetEpoch();
  const epochIncreased = prevEpoch !== null && next.resetEpoch > prevEpoch;

  if (prevEpoch === null || next.resetEpoch > prevEpoch) {
    knownResetEpoch = next.resetEpoch;
    writeStoredResetEpoch(next.resetEpoch);
  } else if (knownResetEpoch === null) {
    knownResetEpoch = prevEpoch;
  }

  storeSnapshot = next;
  storeConnected = true;
  storeError = null;
  lastReceivedAtMs = Date.now();

  if (broadcastCrossTab && sharedBroadcastChannel) {
    try {
      sharedBroadcastChannel.postMessage({ type: 'snapshot', snapshot: next });
    } catch {
      // Ignore BroadcastChannel serialization/closed errors
    }
  }

  notifySubscribers();

  if (epochIncreased) {
    for (const sub of Array.from(subscribers)) {
      const callback = sub.getOnResetEpochChange();
      callback?.(next.resetEpoch, next);
    }
  }
}

async function refreshSharedState(): Promise<void> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    try {
      const res = await fetch('/api/state', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || `Eroare la încărcarea stării (${res.status})`);
      }
      const data = (await res.json()) as FestivalSnapshot;
      publishSnapshot(data, false);
    } catch (err) {
      storeError = err instanceof Error ? err.message : 'Eroare de conexiune la server';
      notifySubscribers();
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

function ensureSharedTransportsStarted(): void {
  if (typeof window === 'undefined') return;

  if (teardownTimer !== null) {
    clearTimeout(teardownTimer);
    teardownTimer = null;
  }

  if (!sharedBroadcastChannel && typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel(SNAPSHOT_BUS_CHANNEL);
      channel.onmessage = (event: MessageEvent<{ type?: string; snapshot?: FestivalSnapshot }>) => {
        if (event.data?.type === 'snapshot' && event.data.snapshot) {
          publishSnapshot(event.data.snapshot, false);
        }
      };
      sharedBroadcastChannel = channel;
    } catch {
      sharedBroadcastChannel = null;
    }
  }

  if (!sharedEventSource && typeof EventSource !== 'undefined') {
    const es = new EventSource('/api/events');

    const handleEvent = (event: MessageEvent<string>) => {
      if (!event.data) return;
      try {
        const parsed = JSON.parse(event.data) as FestivalSnapshot;
        if (parsed && typeof parsed.festivalClock === 'number') {
          storeConnected = true;
          publishSnapshot(parsed, false);
        }
      } catch {
        // Ignore malformed or keepalive frames
      }
    };

    es.onopen = () => {
      storeConnected = true;
      storeError = null;
      notifySubscribers();
    };

    es.addEventListener('snapshot', handleEvent as EventListener);
    es.onmessage = handleEvent;

    es.onerror = () => {
      storeConnected = false;
      notifySubscribers();
    };

    sharedEventSource = es;
  }

  if (fallbackPollTimer === null) {
    fallbackPollTimer = setInterval(() => {
      if (subscribers.size === 0) return;
      if (Date.now() - lastReceivedAtMs >= FALLBACK_POLL_INTERVAL_MS) {
        void refreshSharedState();
      }
    }, FALLBACK_POLL_INTERVAL_MS);
  }

  if (storeSnapshot === null || Date.now() - lastReceivedAtMs >= FALLBACK_POLL_INTERVAL_MS) {
    void refreshSharedState();
  }
}

function scheduleSharedTransportsTeardownIfIdle(): void {
  if (subscribers.size > 0 || teardownTimer !== null) return;

  teardownTimer = setTimeout(() => {
    teardownTimer = null;
    if (subscribers.size > 0) return;

    if (sharedEventSource) {
      sharedEventSource.close();
      sharedEventSource = null;
    }
    if (sharedBroadcastChannel) {
      try {
        sharedBroadcastChannel.close();
      } catch {
        // Ignore
      }
      sharedBroadcastChannel = null;
    }
    if (fallbackPollTimer !== null) {
      clearInterval(fallbackPollTimer);
      fallbackPollTimer = null;
    }
    storeConnected = false;
  }, 300);
}

export function useFestivalSnapshot(options?: {
  onResetEpochChange?: (newEpoch: number, snapshot: FestivalSnapshot) => void;
}): {
  snapshot: FestivalSnapshot | null;
  connected: boolean;
  error: string | null;
  refresh: () => Promise<void>;
} {
  const [, setTick] = useState(0);
  const onResetEpochChangeRef = useRef(options?.onResetEpochChange);
  onResetEpochChangeRef.current = options?.onResetEpochChange;

  useEffect(() => {
    const subscriber: SnapshotSubscriber = {
      onStoreChange: () => {
        setTick((n) => n + 1);
      },
      getOnResetEpochChange: () => onResetEpochChangeRef.current,
    };

    subscribers.add(subscriber);
    ensureSharedTransportsStarted();
    setTick((n) => n + 1);

    return () => {
      subscribers.delete(subscriber);
      scheduleSharedTransportsTeardownIfIdle();
    };
  }, []);

  const refresh = useCallback(async () => {
    await refreshSharedState();
  }, []);

  return {
    snapshot: storeSnapshot,
    connected: storeConnected,
    error: storeError,
    refresh,
  };
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });

  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string; message?: string; messageRo?: string })
    | null;

  if (!res.ok) {
    const msg =
      data?.error ||
      data?.messageRo ||
      data?.message ||
      `Cererea către ${url} a eșuat (${res.status})`;
    throw new Error(msg);
  }

  if (data === null) {
    throw new Error(`Răspuns invalid de la ${url}`);
  }

  return data;
}

export async function apiParsePlan(prompt: string): Promise<ParsePlanResponse> {
  return requestJson<ParsePlanResponse>('/api/parse-plan', {
    method: 'POST',
    body: JSON.stringify({ prompt }),
  });
}

export async function apiEvaluatePlan(
  plan: Partial<GroupPlanInput>,
): Promise<{ plan: GroupPlanInput; evaluations: SessionEvaluation[] }> {
  return requestJson<{ plan: GroupPlanInput; evaluations: SessionEvaluation[] }>('/api/evaluate', {
    method: 'POST',
    body: JSON.stringify({ plan }),
  });
}

export async function apiCreateDirectBooking(params: {
  sessionId: string;
  plan: GroupPlanInput;
}): Promise<{ booking: BookingRecord; snapshot: FestivalSnapshot }> {
  const res = await requestJson<{ booking: BookingRecord; snapshot: FestivalSnapshot }>(
    '/api/bookings',
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
  );
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiJoinStandby(
  plan: GroupPlanInput,
): Promise<{ standbyRequest: StandbyRequestRecord; snapshot: FestivalSnapshot }> {
  const res = await requestJson<{
    standbyRequest: StandbyRequestRecord;
    snapshot: FestivalSnapshot;
  }>('/api/standby', {
    method: 'POST',
    body: JSON.stringify({ plan }),
  });
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiCancelStandby(
  standbyId: string,
): Promise<{ snapshot: FestivalSnapshot }> {
  const res = await requestJson<{ snapshot: FestivalSnapshot }>(
    `/api/standby/${encodeURIComponent(standbyId)}/cancel`,
    {
      method: 'POST',
    },
  );
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiGetPass(code: string): Promise<PassDetailResponse> {
  const res = await requestJson<PassDetailResponse>(`/api/passes/${encodeURIComponent(code)}`, {
    method: 'GET',
  });
  publishSnapshot(res.snapshot, false);
  return res;
}

export async function apiUpdatePass(
  code: string,
  patch: { currentZone?: FestivalZone; flexible?: boolean },
): Promise<PassDetailResponse> {
  const res = await requestJson<PassDetailResponse>(`/api/passes/${encodeURIComponent(code)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiRespondOffer(
  offerId: string,
  params: { actor: 'FLEX' | 'STANDBY'; accept: boolean },
): Promise<{ offer: SwapOfferRecord; snapshot: FestivalSnapshot }> {
  const res = await requestJson<{ offer: SwapOfferRecord; snapshot: FestivalSnapshot }>(
    `/api/offers/${encodeURIComponent(offerId)}/respond`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
  );
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiCancelBooking(
  bookingId: string,
): Promise<{ snapshot: FestivalSnapshot }> {
  const res = await requestJson<{ snapshot: FestivalSnapshot }>(
    `/api/bookings/${encodeURIComponent(bookingId)}/cancel`,
    {
      method: 'POST',
    },
  );
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiRecordWalkIn(
  sessionId: string,
  partySize: number,
): Promise<{ booking: BookingRecord; snapshot: FestivalSnapshot }> {
  const res = await requestJson<{ booking: BookingRecord; snapshot: FestivalSnapshot }>(
    `/api/sessions/${encodeURIComponent(sessionId)}/walkin`,
    {
      method: 'POST',
      body: JSON.stringify({ partySize }),
    },
  );
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiCheckIn(
  passCode: string,
  presentCount: number,
): Promise<CheckInResponse> {
  const res = await fetch('/api/checkin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ passCode, presentCount }),
  });

  const data = (await res.json().catch(() => null)) as
    | (CheckInResponse & { error?: string })
    | null;

  if (
    data &&
    typeof data.ok === 'boolean' &&
    typeof data.duplicate === 'boolean' &&
    typeof data.messageRo === 'string' &&
    data.snapshot
  ) {
    publishSnapshot(data.snapshot, true);
    return data;
  }

  throw new Error(data?.error || `Eroare la check-in (${res.status})`);
}

export async function apiOpsSetClock(
  clockHHMM: string,
): Promise<{ snapshot: FestivalSnapshot }> {
  const res = await requestJson<{ snapshot: FestivalSnapshot }>('/api/ops/clock', {
    method: 'POST',
    body: JSON.stringify({ clockHHMM }),
  });
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiOpsUpdateShow(
  showId: string,
  timeHHMM: string,
): Promise<{ snapshot: FestivalSnapshot }> {
  const res = await requestJson<{ snapshot: FestivalSnapshot }>('/api/ops/shows', {
    method: 'POST',
    body: JSON.stringify({ showId, timeHHMM }),
  });
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiOpsExpireOffers(): Promise<{
  expiredCount: number;
  snapshot: FestivalSnapshot;
}> {
  const res = await requestJson<{ expiredCount: number; snapshot: FestivalSnapshot }>(
    '/api/ops/expire-offers',
    {
      method: 'POST',
    },
  );
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiOpsReset(): Promise<{ snapshot: FestivalSnapshot }> {
  const res = await requestJson<{ snapshot: FestivalSnapshot }>('/api/ops/reset', {
    method: 'POST',
  });
  publishSnapshot(res.snapshot, true);
  return res;
}

export async function apiGetNetworkInfo(): Promise<{
  lanOrigin: string;
  port: number;
  ipv4Addresses: string[];
}> {
  return requestJson<{ lanOrigin: string; port: number; ipv4Addresses: string[] }>(
    '/api/network-info',
    {
      method: 'GET',
    },
  );
}
