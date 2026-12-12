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

const STORAGE_KEY = 'setroute-festival-state-v3';
const DEVICE_GROUP_SESSION_KEY = 'setroute-device-group-id-v3';
const CHANNEL_NAME = 'setroute-room-solaria-v3';

const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL ?? 'https://wxzaqyopfcyhulovtdup.supabase.co';
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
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

function resolveInitialDeviceGroupId(): {
  groupId: string;
  scannedTotemZoneId?: string;
  joinedExisting: boolean;
} {
  const params = new URLSearchParams(window.location.search);
  const joinId = params.get('join') ?? params.get('group');
  const totemZone = params.get('totem') ?? params.get('at') ?? undefined;

  if (joinId) {
    try {
      window.sessionStorage.setItem(DEVICE_GROUP_SESSION_KEY, joinId);
    } catch {
      // Ignore storage error
    }
    return { groupId: joinId, scannedTotemZoneId: totemZone, joinedExisting: true };
  }

  try {
    const existing = window.sessionStorage.getItem(DEVICE_GROUP_SESSION_KEY);
    if (existing) {
      return { groupId: existing, scannedTotemZoneId: totemZone, joinedExisting: false };
    }
    const freshId = `visitor-${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(DEVICE_GROUP_SESSION_KEY, freshId);
    return { groupId: freshId, scannedTotemZoneId: totemZone, joinedExisting: false };
  } catch {
    return {
      groupId: `visitor-${Math.random().toString(36).slice(2, 8)}`,
      scannedTotemZoneId: totemZone,
      joinedExisting: false,
    };
  }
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
  /** The real group belonging to THIS smartphone / scanned QR session */
  deviceGroup: FanGroup;
  scannedTotemZoneId?: string;
  setTotemLocation: (zoneId: string) => void;
  joinSharedGroup: (groupId: string) => void;
  updateGroupPlan: (group: FanGroup) => void;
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
  const initialIdentity = useMemo(() => resolveInitialDeviceGroupId(), []);
  const [deviceGroupId, setDeviceGroupId] = useState<string>(initialIdentity.groupId);
  const [scannedTotemZoneId, setScannedTotemZoneId] = useState<string | undefined>(
    initialIdentity.scannedTotemZoneId,
  );

  const [envelope, setEnvelope] = useState<SyncEnvelope>(loadPersistedEnvelope);
  const envelopeRef = useRef<SyncEnvelope>(envelope);
  envelopeRef.current = envelope;

  const [syncMode, setSyncMode] = useState<SyncConnectionMode>('connecting');
  const [peerCount, setPeerCount] = useState<number>(1);

  const localBroadcastRef = useRef<BroadcastChannel | null>(null);
  const supaChannelRef = useRef<RealtimeChannel | null>(null);

  const persistLocal = useCallback((env: SyncEnvelope) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(env));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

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
        if (!forceReset && incoming.version < current.version) {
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

  // Ensure THIS phone's visitor group exists in shared festival state when on consumer route
  useEffect(() => {
    const isConsumerView =
      !window.location.pathname.startsWith('/organizer') &&
      !window.location.pathname.startsWith('/staff');
    if (!isConsumerView) return;

    const current = envelopeRef.current.state;
    const existing = current.groups.find((g) => g.id === deviceGroupId);
    const validTotem =
      scannedTotemZoneId && current.zones.some((z) => z.id === scannedTotemZoneId)
        ? scannedTotemZoneId
        : undefined;

    if (!existing) {
      const startZoneId = validTotem ?? 'solaris-side';
      const showAtZone = current.shows.find((s) => s.stageZoneId === startZoneId);
      const mainShow = current.shows.find((s) => s.stageZoneId === 'nebula-arena');
      const shortTag = deviceGroupId.slice(-3).toUpperCase();

      const visitorGroup: FanGroup = {
        id: deviceGroupId,
        name: `Gașca #${shortTag}`,
        leaderName: `Vizitator ${shortTag}`,
        size: 4,
        currentZoneId: startZoneId,
        stayUntilShowId: showAtZone?.id,
        freeFromMinutes: showAtZone
          ? showAtZone.endMinutes + showAtZone.delayMinutes
          : current.clockMinutes,
        nextShowId: mainShow?.id,
        arrivalBufferMinutes: 15,
        flexibleForEarlierMove: true,
        preferredCategory: 'all',
      };
      mutate((s) => upsertFanGroup(s, visitorGroup));
    } else if (validTotem && existing.currentZoneId !== validTotem && initialIdentity.scannedTotemZoneId) {
      const showAtZone = current.shows.find((s) => s.stageZoneId === validTotem);
      mutate((s) =>
        upsertFanGroup(s, {
          ...existing,
          currentZoneId: validTotem,
          stayUntilShowId: showAtZone?.id,
          freeFromMinutes: showAtZone
            ? showAtZone.endMinutes + showAtZone.delayMinutes
            : s.clockMinutes,
        }),
      );
    }
  }, [deviceGroupId, initialIdentity.scannedTotemZoneId, mutate, scannedTotemZoneId]);

  // Local BroadcastChannel + storage sync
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

  // Supabase Realtime WebSocket Broadcast + Presence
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

  const deviceGroup = useMemo<FanGroup>(() => {
    const found = envelope.state.groups.find((g) => g.id === deviceGroupId);
    if (found) return found;
    return {
      id: deviceGroupId,
      name: 'Gașca Mea',
      leaderName: 'Vizitator',
      size: 4,
      currentZoneId: scannedTotemZoneId ?? 'solaris-side',
      stayUntilShowId: 'show-side-sunset',
      freeFromMinutes: envelope.state.clockMinutes,
      nextShowId: 'show-main-headliner',
      arrivalBufferMinutes: 15,
      flexibleForEarlierMove: true,
      preferredCategory: 'all',
    };
  }, [deviceGroupId, envelope.state.clockMinutes, envelope.state.groups, scannedTotemZoneId]);

  const setTotemLocation = useCallback(
    (zoneId: string) => {
      setScannedTotemZoneId(zoneId);
      const current = envelopeRef.current.state;
      const showAtZone = current.shows.find((s) => s.stageZoneId === zoneId);
      mutate((s) =>
        upsertFanGroup(s, {
          ...deviceGroup,
          currentZoneId: zoneId,
          stayUntilShowId: showAtZone?.id,
          freeFromMinutes: showAtZone
            ? showAtZone.endMinutes + showAtZone.delayMinutes
            : s.clockMinutes,
        }),
      );
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('totem', zoneId);
      window.history.replaceState({}, '', nextUrl.toString());
    },
    [deviceGroup, mutate],
  );

  const joinSharedGroup = useCallback((groupId: string) => {
    setDeviceGroupId(groupId);
    try {
      window.sessionStorage.setItem(DEVICE_GROUP_SESSION_KEY, groupId);
    } catch {
      // Ignore storage error
    }
  }, []);

  const updateGroupPlan = useCallback(
    (group: FanGroup) => {
      mutate((s) => upsertFanGroup(s, group));
    },
    [mutate],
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
      deviceGroup,
      scannedTotemZoneId,
      setTotemLocation,
      joinSharedGroup,
      updateGroupPlan,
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
      addCustomVenue,
      advanceClock,
      bookOption,
      cancelBooking,
      checkInPass,
      deviceGroup,
      envelope.state,
      envelope.version,
      joinSharedGroup,
      joinStandby,
      patchShow,
      patchVenue,
      peerCount,
      resetScenario,
      respondOffer,
      scannedTotemZoneId,
      sendWalkIns,
      setClock,
      setTotemLocation,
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
