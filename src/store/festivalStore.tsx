import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import { createInitialFestivalState } from '@/data/festivalMapGeo';
import {
  addCustomVenueToFestival,
  cancelExistingBooking,
  createBookingFromOption,
  fillWithWalkIns,
  joinStandbyQueue,
  respondToSwapOffer,
  setFestivalClock,
  updateShowSchedule,
  updateVenueTelemetry,
  upsertFanGroup,
  verifyPassCheckIn,
} from '@/engine/redistributionEngine';
import type {
  FanGroup,
  FestivalState,
  StageShow,
  VenueConfig,
} from '@/types/festival';

const STORAGE_KEY = 'setroute-festival-state-v2';
const ACTIVE_GROUP_KEY = 'setroute-active-group-v2';
const CHANNEL_NAME = 'setroute-room-solaria-v2';

const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ??
  'https://wxzaqyopfcyhulovtdup.supabase.co';
const SUPABASE_PUBLISHABLE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ??
  'sb_publishable_UFbwB8jmaLCMuyYx6cBOBA_pnuRxgQP';

interface SyncEnvelope {
  senderId: string;
  version: number;
  updatedAt: number;
  state: FestivalState;
}

function loadPersistedEnvelope(): SyncEnvelope {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SyncEnvelope;
      if (parsed && parsed.state && Array.isArray(parsed.state.venues)) {
        return parsed;
      }
    }
  } catch {
    // Fall back to fresh initial preset
  }
  return {
    senderId: 'init',
    version: 1,
    updatedAt: Date.now(),
    state: createInitialFestivalState('pitch-1905'),
  };
}

export type SyncConnectionMode = 'connecting' | 'cloud-realtime' | 'local-tabs';

export interface CheckInFeedback {
  accepted: boolean;
  duplicate: boolean;
  message: string;
}

export interface FestivalContextValue {
  state: FestivalState;
  version: number;
  syncMode: SyncConnectionMode;
  peerCount: number;
  activeGroupId: string;
  activeGroup: FanGroup;
  setActiveGroupId: (groupId: string) => void;
  updateGroupPlan: (group: FanGroup) => void;
  createNewGroup: (name: string, leaderName: string, size: number) => FanGroup;
  bookOption: (groupId: string, optionId: string) => void;
  joinStandby: (groupId: string, targetVenueId?: string) => void;
  cancelBooking: (bookingId: string, actor?: string) => void;
  respondOffer: (offerId: string, party: 'mover' | 'standby', accept: boolean) => void;
  sendWalkIns: (venueId: string, count: number, slotId?: string) => void;
  checkInPass: (passCode: string, presentCount?: number) => CheckInFeedback;
  setClock: (clockMinutes: number) => void;
  advanceClock: (deltaMinutes: number) => void;
  patchShow: (
    showId: string,
    patch: Partial<Pick<StageShow, 'startMinutes' | 'endMinutes' | 'delayMinutes'>>,
  ) => void;
  patchVenue: (
    venueId: string,
    patch: Partial<
      Pick<
        VenueConfig,
        | 'openSeats'
        | 'totalSeats'
        | 'queueWaitMinutes'
        | 'durationMinutes'
        | 'maxGroupSize'
        | 'isOpen'
        | 'waitingWalkIns'
      >
    >,
  ) => void;
  addCustomVenue: (params: {
    name: string;
    category: VenueConfig['category'];
    mode: VenueConfig['mode'];
    openSeats: number;
    queueWaitMinutes: number;
    durationMinutes: number;
    maxGroupSize: number;
    lng: number;
    lat: number;
  }) => void;
  resetScenario: (preset?: 'pitch-1905' | 'full-evening') => void;
}

const FestivalContext = createContext<FestivalContextValue | null>(null);

export function FestivalProvider({ children }: { children: ReactNode }) {
  const clientIdRef = useRef<string>(
    `peer-${Math.random().toString(36).slice(2, 9)}`,
  );
  const [envelope, setEnvelope] = useState<SyncEnvelope>(loadPersistedEnvelope);
  const envelopeRef = useRef<SyncEnvelope>(envelope);
  envelopeRef.current = envelope;

  const [syncMode, setSyncMode] = useState<SyncConnectionMode>('connecting');
  const [peerCount, setPeerCount] = useState<number>(1);
  const [activeGroupId, setActiveGroupIdState] = useState<string>(() => {
    try {
      return window.localStorage.getItem(ACTIVE_GROUP_KEY) ?? 'group-edi';
    } catch {
      return 'group-edi';
    }
  });

  const localBroadcastRef = useRef<BroadcastChannel | null>(null);
  const supaChannelRef = useRef<RealtimeChannel | null>(null);

  const persistLocal = useCallback((env: SyncEnvelope) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(env));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const broadcastEnvelope = useCallback(
    (nextEnv: SyncEnvelope) => {
      persistLocal(nextEnv);
      localBroadcastRef.current?.postMessage({
        type: 'STATE_SYNC',
        envelope: nextEnv,
      });
      if (supaChannelRef.current) {
        void supaChannelRef.current.send({
          type: 'broadcast',
          event: 'state_sync',
          payload: nextEnv,
        });
      }
    },
    [persistLocal],
  );

  const applyIncomingEnvelope = useCallback(
    (incoming: SyncEnvelope, forceReset = false) => {
      if (!incoming || !incoming.state || incoming.senderId === clientIdRef.current) {
        return;
      }
      setEnvelope((current) => {
        if (
          !forceReset &&
          incoming.version < current.version
        ) {
          return current;
        }
        if (
          !forceReset &&
          incoming.version === current.version &&
          incoming.updatedAt <= current.updatedAt
        ) {
          return current;
        }
        persistLocal(incoming);
        return incoming;
      });
    },
    [persistLocal],
  );

  // Set up Local BroadcastChannel + storage event listener (instant 0ms offline cross-tab sync)
  useEffect(() => {
    if ('BroadcastChannel' in window) {
      const bc = new BroadcastChannel(CHANNEL_NAME);
      localBroadcastRef.current = bc;
      bc.onmessage = (ev) => {
        const msg = ev.data as {
          type?: string;
          envelope?: SyncEnvelope;
          forceReset?: boolean;
        };
        if (msg?.type === 'STATE_SYNC' && msg.envelope) {
          applyIncomingEnvelope(msg.envelope, Boolean(msg.forceReset));
        } else if (msg?.type === 'REQUEST_STATE' && envelopeRef.current.version > 1) {
          bc.postMessage({ type: 'STATE_SYNC', envelope: envelopeRef.current });
        }
      };
      bc.postMessage({ type: 'REQUEST_STATE' });
    }

    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_KEY && ev.newValue) {
        try {
          const parsed = JSON.parse(ev.newValue) as SyncEnvelope;
          applyIncomingEnvelope(parsed);
        } catch {
          // Ignore malformed JSON
        }
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('storage', handleStorage);
      localBroadcastRef.current?.close();
      localBroadcastRef.current = null;
    };
  }, [applyIncomingEnvelope]);

  // Set up Supabase Realtime WebSocket Broadcast + Presence (cross-phone / cross-laptop sync)
  useEffect(() => {
    if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
      setSyncMode('local-tabs');
      return;
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      realtime: { params: { eventsPerSecond: 20 } },
    });

    const channel = supabase.channel(CHANNEL_NAME, {
      config: {
        broadcast: { self: false },
        presence: { key: clientIdRef.current },
      },
    });
    supaChannelRef.current = channel;

    channel
      .on('broadcast', { event: 'state_sync' }, ({ payload }) => {
        applyIncomingEnvelope(payload as SyncEnvelope);
      })
      .on('broadcast', { event: 'state_reset' }, ({ payload }) => {
        applyIncomingEnvelope(payload as SyncEnvelope, true);
      })
      .on('broadcast', { event: 'request_state' }, () => {
        if (envelopeRef.current.version > 1) {
          void channel.send({
            type: 'broadcast',
            event: 'state_sync',
            payload: envelopeRef.current,
          });
        }
      })
      .on('presence', { event: 'sync' }, () => {
        const presenceState = channel.presenceState();
        const count = Math.max(1, Object.keys(presenceState).length);
        setPeerCount(count);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setSyncMode('cloud-realtime');
          void channel.track({ joinedAt: Date.now() });
          void channel.send({
            type: 'broadcast',
            event: 'request_state',
            payload: { senderId: clientIdRef.current },
          });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setSyncMode('local-tabs');
        }
      });

    const fallbackTimer = window.setTimeout(() => {
      setSyncMode((prev) => (prev === 'connecting' ? 'local-tabs' : prev));
    }, 4500);

    return () => {
      window.clearTimeout(fallbackTimer);
      supaChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [applyIncomingEnvelope]);

  const mutate = useCallback(
    (updater: (prev: FestivalState) => FestivalState, isReset = false) => {
      const current = envelopeRef.current;
      const nextState = updater(current.state);
      const nextEnv: SyncEnvelope = {
        senderId: clientIdRef.current,
        version: current.version + 1,
        updatedAt: Date.now(),
        state: nextState,
      };
      envelopeRef.current = nextEnv;
      setEnvelope(nextEnv);
      persistLocal(nextEnv);

      localBroadcastRef.current?.postMessage({
        type: 'STATE_SYNC',
        envelope: nextEnv,
        forceReset: isReset,
      });

      if (supaChannelRef.current) {
        void supaChannelRef.current.send({
          type: 'broadcast',
          event: isReset ? 'state_reset' : 'state_sync',
          payload: nextEnv,
        });
      } else {
        broadcastEnvelope(nextEnv);
      }
    },
    [broadcastEnvelope, persistLocal],
  );

  const setActiveGroupId = useCallback((groupId: string) => {
    setActiveGroupIdState(groupId);
    try {
      window.localStorage.setItem(ACTIVE_GROUP_KEY, groupId);
    } catch {
      // Ignore storage error
    }
  }, []);

  const activeGroup = useMemo(() => {
    return (
      envelope.state.groups.find((g) => g.id === activeGroupId) ??
      envelope.state.groups[0]
    );
  }, [activeGroupId, envelope.state.groups]);

  const updateGroupPlan = useCallback(
    (group: FanGroup) => {
      mutate((s) => upsertFanGroup(s, group));
    },
    [mutate],
  );

  const createNewGroup = useCallback(
    (name: string, leaderName: string, size: number): FanGroup => {
      const id = `group-${Date.now().toString(36)}`;
      const fresh: FanGroup = {
        id,
        name: name.trim() || `${leaderName}'s Group`,
        leaderName: leaderName.trim() || 'Guest',
        size: Math.max(1, Math.min(8, size)),
        currentZoneId: 'solaris-side',
        freeFromMinutes: envelopeRef.current.state.clockMinutes,
        nextShowId: 'show-main-headliner',
        arrivalBufferMinutes: 15,
        flexibleForEarlierMove: true,
        preferredCategory: 'all',
      };
      mutate((s) => upsertFanGroup(s, fresh));
      setActiveGroupId(id);
      return fresh;
    },
    [mutate, setActiveGroupId],
  );

  const bookOption = useCallback(
    (groupId: string, optionId: string) => {
      mutate((s) => createBookingFromOption(s, groupId, optionId));
    },
    [mutate],
  );

  const joinStandby = useCallback(
    (groupId: string, targetVenueId?: string) => {
      mutate((s) => joinStandbyQueue(s, groupId, targetVenueId));
    },
    [mutate],
  );

  const cancelBooking = useCallback(
    (bookingId: string, actor?: string) => {
      mutate((s) => cancelExistingBooking(s, bookingId, actor));
    },
    [mutate],
  );

  const respondOffer = useCallback(
    (offerId: string, party: 'mover' | 'standby', accept: boolean) => {
      mutate((s) => respondToSwapOffer(s, offerId, party, accept));
    },
    [mutate],
  );

  const sendWalkIns = useCallback(
    (venueId: string, count: number, slotId?: string) => {
      mutate((s) => fillWithWalkIns(s, venueId, count, slotId));
    },
    [mutate],
  );

  const checkInPass = useCallback(
    (passCode: string, presentCount?: number): CheckInFeedback => {
      const outcome = verifyPassCheckIn(
        envelopeRef.current.state,
        passCode,
        presentCount,
      );
      mutate(() => outcome.state);
      return {
        accepted: outcome.accepted,
        duplicate: outcome.duplicate,
        message: outcome.message,
      };
    },
    [mutate],
  );

  const setClock = useCallback(
    (clockMinutes: number) => {
      mutate((s) => setFestivalClock(s, clockMinutes));
    },
    [mutate],
  );

  const advanceClock = useCallback(
    (deltaMinutes: number) => {
      mutate((s) => setFestivalClock(s, s.clockMinutes + deltaMinutes));
    },
    [mutate],
  );

  const patchShow = useCallback(
    (
      showId: string,
      patch: Partial<Pick<StageShow, 'startMinutes' | 'endMinutes' | 'delayMinutes'>>,
    ) => {
      mutate((s) => updateShowSchedule(s, showId, patch));
    },
    [mutate],
  );

  const patchVenue = useCallback(
    (
      venueId: string,
      patch: Partial<
        Pick<
          VenueConfig,
          | 'openSeats'
          | 'totalSeats'
          | 'queueWaitMinutes'
          | 'durationMinutes'
          | 'maxGroupSize'
          | 'isOpen'
          | 'waitingWalkIns'
        >
      >,
    ) => {
      mutate((s) => updateVenueTelemetry(s, venueId, patch));
    },
    [mutate],
  );

  const addCustomVenue = useCallback(
    (params: {
      name: string;
      category: VenueConfig['category'];
      mode: VenueConfig['mode'];
      openSeats: number;
      queueWaitMinutes: number;
      durationMinutes: number;
      maxGroupSize: number;
      lng: number;
      lat: number;
    }) => {
      mutate((s) => addCustomVenueToFestival(s, params));
    },
    [mutate],
  );

  const resetScenario = useCallback(
    (preset: 'pitch-1905' | 'full-evening' = 'pitch-1905') => {
      mutate(() => createInitialFestivalState(preset), true);
    },
    [mutate],
  );

  const value = useMemo<FestivalContextValue>(
    () => ({
      state: envelope.state,
      version: envelope.version,
      syncMode,
      peerCount,
      activeGroupId: activeGroup.id,
      activeGroup,
      setActiveGroupId,
      updateGroupPlan,
      createNewGroup,
      bookOption,
      joinStandby,
      cancelBooking,
      respondOffer,
      sendWalkIns,
      checkInPass,
      setClock,
      advanceClock,
      patchShow,
      patchVenue,
      addCustomVenue,
      resetScenario,
    }),
    [
      activeGroup,
      addCustomVenue,
      advanceClock,
      bookOption,
      cancelBooking,
      checkInPass,
      createNewGroup,
      envelope.state,
      envelope.version,
      joinStandby,
      patchShow,
      patchVenue,
      peerCount,
      resetScenario,
      respondOffer,
      sendWalkIns,
      setActiveGroupId,
      setClock,
      syncMode,
      updateGroupPlan,
    ],
  );

  return <FestivalContext.Provider value={value}>{children}</FestivalContext.Provider>;
}

export function useFestival() {
  const ctx = useContext(FestivalContext);
  if (!ctx) {
    throw new Error('useFestival must be used within a FestivalProvider');
  }
  return ctx;
}
