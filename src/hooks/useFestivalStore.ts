import { useEffect, useMemo, useState } from 'react';
import type {
  AgentUiDirectives,
  ExecutedToolRecord,
} from '@/core/agent/agentTools';
import type { AgentTranscriptTurn } from '@/core/agent/geminiFestivalAgent';
import { computeEffectiveFestivalSeconds } from '@/core/domain/clockAndLineup';
import { createDefaultLiveFestivalState } from '@/core/domain/seed';
import type {
  BookingPass,
  CrewProfile,
  FestivalCommand,
  FestivalCommandResult,
  FestivalStateSnapshot,
  FlowQueuePass,
  StandbyRequest,
  SwapEscrow,
} from '@/core/domain/types';
import { generateSafeClientId } from '@/lib/clientSession';

const CREW_ID_STORAGE_KEY = 'setroute_hybrid_crew_id_v2';
const BROADCAST_CHANNEL_NAME = 'setroute_hybrid_festival_v2';

export function initOrRestoreCrewId(): { crewId: string; isFreshScan: boolean } {
  if (typeof window === 'undefined') {
    return { crewId: generateSafeClientId().replace(/^cli_/, 'crew_'), isFreshScan: false };
  }

  const params = new URLSearchParams(window.location.search);
  const isFresh = params.get('fresh') === '1';

  if (isFresh) {
    const fresh = generateSafeClientId().replace(/^cli_/, 'crew_');
    try {
      window.sessionStorage.setItem(CREW_ID_STORAGE_KEY, fresh);
    } catch {
      // Ignore storage access errors
    }
    try {
      const cleanPath = window.location.pathname || '/app';
      window.history.replaceState({}, '', cleanPath);
    } catch {
      // Ignore history API errors
    }
    return { crewId: fresh, isFreshScan: true };
  }

  try {
    const existing = window.sessionStorage.getItem(CREW_ID_STORAGE_KEY);
    if (existing && existing.trim()) {
      return { crewId: existing.trim(), isFreshScan: false };
    }
    const created = generateSafeClientId().replace(/^cli_/, 'crew_');
    window.sessionStorage.setItem(CREW_ID_STORAGE_KEY, created);
    return { crewId: created, isFreshScan: false };
  } catch {
    return { crewId: generateSafeClientId().replace(/^cli_/, 'crew_'), isFreshScan: false };
  }
}

export function persistActiveCrewId(crewId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CREW_ID_STORAGE_KEY, crewId);
  } catch {
    // Ignore
  }
}

interface StoreContainer {
  snapshot: FestivalStateSnapshot;
  connected: boolean;
  hydrated: boolean;
  error: string | null;
  serverTimeOffsetMs: number;
  listeners: Set<() => void>;
  eventSource: EventSource | null;
  pollTimer: number | null;
  channel: BroadcastChannel | null;
  transportMode: 'unknown' | 'sse' | 'poll';
  started: boolean;
}

const singletonStore: StoreContainer = {
  snapshot: createDefaultLiveFestivalState(Date.now()),
  connected: false,
  hydrated: false,
  error: null,
  serverTimeOffsetMs: 0,
  listeners: new Set(),
  eventSource: null,
  pollTimer: null,
  channel: null,
  transportMode: 'unknown',
  started: false,
};

function notifyListeners(): void {
  for (const fn of singletonStore.listeners) {
    fn();
  }
}

export function applyIncomingSnapshot(
  snap: FestivalStateSnapshot | undefined,
  broadcastToTabs = false,
): void {
  if (!snap || typeof snap !== 'object' || !Array.isArray(snap.venues)) return;
  if (
    singletonStore.hydrated &&
    snap.version < singletonStore.snapshot.version
  ) {
    return;
  }

  singletonStore.snapshot = snap;
  singletonStore.connected = true;
  singletonStore.hydrated = true;
  singletonStore.error = null;
  if (typeof snap.serverNowMs === 'number') {
    singletonStore.serverTimeOffsetMs = snap.serverNowMs - Date.now();
  }
  notifyListeners();

  if (broadcastToTabs && singletonStore.channel) {
    try {
      singletonStore.channel.postMessage({ type: 'SNAPSHOT', snapshot: snap });
    } catch {
      // Ignore BroadcastChannel errors
    }
  }
}

async function fetchSnapshotOnce(): Promise<void> {
  try {
    const res = await fetch('/api/festival', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const rtHeader = res.headers.get('X-SetRoute-Realtime');
    if (rtHeader === 'poll' && singletonStore.transportMode !== 'poll') {
      switchToPolling();
    }
    if (!res.ok) return;
    const data = (await res.json()) as FestivalStateSnapshot;
    applyIncomingSnapshot(data, false);
  } catch {
    if (singletonStore.connected) {
      singletonStore.connected = false;
      notifyListeners();
    }
  }
}

function switchToPolling(): void {
  singletonStore.transportMode = 'poll';
  if (singletonStore.eventSource) {
    singletonStore.eventSource.close();
    singletonStore.eventSource = null;
  }
  if (singletonStore.pollTimer === null && typeof window !== 'undefined') {
    singletonStore.pollTimer = window.setInterval(() => {
      void fetchSnapshotOnce();
    }, 2000);
  }
}

function startTransportIfNeeded(): void {
  if (singletonStore.started || typeof window === 'undefined') return;
  singletonStore.started = true;

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.onmessage = (ev: MessageEvent<{ type?: string; snapshot?: FestivalStateSnapshot }>) => {
        if (ev.data?.type === 'SNAPSHOT' && ev.data.snapshot) {
          applyIncomingSnapshot(ev.data.snapshot, false);
        } else if (ev.data?.type === 'PING_REFRESH') {
          void fetchSnapshotOnce();
        }
      };
      singletonStore.channel = ch;
    } catch {
      // Ignore
    }
  }

  void fetchSnapshotOnce();

  if (typeof EventSource !== 'undefined') {
    try {
      const es = new EventSource('/api/festival/stream');
      singletonStore.eventSource = es;

      es.addEventListener('festival_state', (event: MessageEvent<string>) => {
        try {
          const parsed = JSON.parse(event.data) as FestivalStateSnapshot;
          singletonStore.transportMode = 'sse';
          applyIncomingSnapshot(parsed, false);
        } catch {
          // Ignore malformed frame
        }
      });

      es.onerror = () => {
        // Serverless deployments return 204 -> fall back seamlessly to 2s polling
        switchToPolling();
      };
    } catch {
      switchToPolling();
    }
  } else {
    switchToPolling();
  }

  window.addEventListener('focus', () => {
    void fetchSnapshotOnce();
  });
}

export async function sendFestivalCommand(
  command: FestivalCommand,
): Promise<FestivalCommandResult> {
  const res = await fetch('/api/festival/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });

  const payload = (await res.json()) as FestivalCommandResult & {
    error?: string;
  };
  if (payload?.snapshot) {
    applyIncomingSnapshot(payload.snapshot, true);
  }

  if (!res.ok || !payload.ok) {
    const errMsg =
      (!payload.ok && payload.error) ||
      'Nu am putut procesa acțiunea. Încearcă din nou.';
    throw new Error(errMsg);
  }

  return payload;
}

export interface ClientAgentTurnResult {
  replyText: string;
  interactionId: string | null;
  toolCallsExecuted: ExecutedToolRecord[];
  uiDirectives: AgentUiDirectives;
  snapshot: FestivalStateSnapshot;
  fallbackUsed: boolean;
  modelUsed: string;
}

export async function sendFestivalAgentTurn(params: {
  crewId: string;
  message: string;
  recentMessages?: readonly AgentTranscriptTurn[];
}): Promise<ClientAgentTurnResult> {
  const res = await fetch('/api/agent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const payload = (await res.json()) as ClientAgentTurnResult & {
    error?: string;
  };

  if (!res.ok) {
    throw new Error(payload.error || 'Asistentul nu a putut răspunde acum.');
  }

  if (payload.snapshot) {
    applyIncomingSnapshot(payload.snapshot, true);
  }

  return payload;
}

export function useFestivalStore(activeCrewId?: string) {
  const [, setTick] = useState(0);
  const [wallNowMs, setWallNowMs] = useState(() => Date.now());

  useEffect(() => {
    startTransportIfNeeded();
    const listener = () => setTick((n) => n + 1);
    singletonStore.listeners.add(listener);
    return () => {
      singletonStore.listeners.delete(listener);
    };
  }, []);

  // Smooth 1:1 real-second clock ticker for live festival time & offer TTLs
  useEffect(() => {
    const timer = window.setInterval(() => {
      setWallNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const snapshot = singletonStore.snapshot;
  const adjustedServerNowMs = wallNowMs + singletonStore.serverTimeOffsetMs;

  const liveClock = useMemo(
    () => computeEffectiveFestivalSeconds(snapshot.clock, adjustedServerNowMs),
    [snapshot.clock, adjustedServerNowMs],
  );

  const myCrew: CrewProfile | null = useMemo(
    () => (activeCrewId ? snapshot.crews[activeCrewId] ?? null : null),
    [snapshot.crews, activeCrewId],
  );

  const myBookings: BookingPass[] = useMemo(() => {
    if (!activeCrewId) return [];
    return Object.values(snapshot.bookings)
      .filter(
        (b) =>
          b.crewId === activeCrewId &&
          (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN'),
      )
      .sort((a, b) => {
        const sa = snapshot.sessions[a.sessionId]?.startMin ?? 0;
        const sb = snapshot.sessions[b.sessionId]?.startMin ?? 0;
        return sa - sb;
      });
  }, [snapshot.bookings, snapshot.sessions, activeCrewId]);

  const myFlowPasses: FlowQueuePass[] = useMemo(() => {
    if (!activeCrewId) return [];
    return Object.values(snapshot.flowPasses)
      .filter((fp) => fp.crewId === activeCrewId && fp.status === 'ACTIVE')
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [snapshot.flowPasses, activeCrewId]);

  const myStandbyRequests: StandbyRequest[] = useMemo(() => {
    if (!activeCrewId) return [];
    return Object.values(snapshot.standbyRequests)
      .filter(
        (r) =>
          r.crewId === activeCrewId &&
          (r.status === 'WAITING' || r.status === 'OFFER_PENDING'),
      )
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [snapshot.standbyRequests, activeCrewId]);

  const myPendingEscrows: SwapEscrow[] = useMemo(() => {
    if (!activeCrewId) return [];
    return Object.values(snapshot.swapEscrows)
      .filter(
        (e) =>
          e.status === 'PENDING' &&
          e.hops.some((h) => h.crewId === activeCrewId),
      )
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [snapshot.swapEscrows, activeCrewId]);

  const hasStageDelays = useMemo(
    () => Object.keys(snapshot.stageOverrides).length > 0,
    [snapshot.stageOverrides],
  );

  return {
    snapshot,
    connected: singletonStore.connected,
    hydrated: singletonStore.hydrated,
    error: singletonStore.error,
    liveClock,
    adjustedServerNowMs,
    myCrew,
    myBookings,
    myFlowPasses,
    myStandbyRequests,
    myPendingEscrows,
    hasStageDelays,
  };
}
