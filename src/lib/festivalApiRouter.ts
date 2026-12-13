import type { FestivalStage } from '../data/mockLineup.js';
import type { FestivalZoneId, VenuePatchPayload } from '../data/mockVenues.js';
import {
  addVenueSlotInState,
  adjustVenueQueueInState,
  bookSlotDirectInState,
  cancelActiveRouteInState,
  cancelSlotBookingInState,
  cancelSlotStandbyInState,
  createActiveRouteInState,
  deleteVenueSlotInState,
  joinSlotStandbyInState,
  occupySlotWalkInState,
  patchVenueInState,
  projectSnapshot,
  rerouteActiveRouteInState,
  resetWorldState,
  respondToSwapOfferInState,
  updateSlotBookingInState,
  verifyCheckInInState,
  type FestivalWorldState,
  type SnapshotScope,
} from './festivalEngine.js';

export function resolveSnapshotScope(params: URLSearchParams): SnapshotScope {
  const role = params.get('role');
  if (role === 'staff') {
    return { kind: 'staff' };
  }
  const clientId = (params.get('clientId') ?? '').trim();
  if (clientId) {
    return { kind: 'client', clientId };
  }
  return { kind: 'public' };
}

export interface ApiDispatchResult {
  handled: boolean;
  status: number;
  payload: unknown;
  mutated: boolean;
  nextState: FestivalWorldState;
}

function asStageOrNull(value: unknown): FestivalStage | null {
  if (
    value === 'Main Stage' ||
    value === 'Side Stage' ||
    value === 'Pulse Stage'
  ) {
    return value;
  }
  return null;
}

function asNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Shared HTTP API dispatcher invoked by both local Vite SSE middleware and Vercel serverless API.
 */
export function dispatchFestivalApiRequest(args: {
  state: FestivalWorldState;
  method: string;
  pathname: string;
  searchParams: URLSearchParams;
  body: Record<string, unknown>;
  nowMs?: number;
}): ApiDispatchResult {
  const { state, method, searchParams, body } = args;
  const nowMs = args.nowMs ?? Date.now();
  const pathname = args.pathname.replace(/\/+$/, '') || '/';
  const scope = resolveSnapshotScope(searchParams);

  const scopeForClient = (clientId?: unknown): SnapshotScope => {
    const cid = typeof clientId === 'string' ? clientId.trim() : '';
    if (cid) return { kind: 'client', clientId: cid };
    return scope;
  };

  // GET /api/venues
  if (method === 'GET' && pathname === '/api/venues') {
    return {
      handled: true,
      status: 200,
      payload: projectSnapshot(state, scope, nowMs),
      mutated: false,
      nextState: state,
    };
  }

  // POST /api/venues/reset-all
  if (method === 'POST' && pathname === '/api/venues/reset-all') {
    const resetState = resetWorldState(state, nowMs);
    return {
      handled: true,
      status: 200,
      payload: projectSnapshot(resetState, { kind: 'staff' }, nowMs),
      mutated: true,
      nextState: resetState,
    };
  }

  // POST /api/venues/:id/join-queue | leave-queue
  const queueMatch = /^\/api\/venues\/([^/]+)\/(join-queue|leave-queue)$/.exec(pathname);
  if (method === 'POST' && queueMatch) {
    const venueId = decodeURIComponent(queueMatch[1]);
    const dir = queueMatch[2] === 'join-queue' ? 'join' : 'leave';
    const res = adjustVenueQueueInState(state, venueId, dir, body.groupSize, nowMs);
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: Boolean(res.stateMutated),
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        venue: res.venue,
        snapshot: projectSnapshot(state, scope, nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/venues/:id/slots
  const addSlotMatch = /^\/api\/venues\/([^/]+)\/slots$/.exec(pathname);
  if (method === 'POST' && addSlotMatch) {
    const venueId = decodeURIComponent(addSlotMatch[1]);
    const res = addVenueSlotInState(
      state,
      venueId,
      {
        startHHMM: String(body.startHHMM ?? ''),
        capacity: asNumberOrNull(body.capacity) ?? undefined,
        durationMinutes: asNumberOrNull(body.durationMinutes) ?? undefined,
      },
      nowMs,
    );
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        slot: res.slot,
        venue: res.venue,
        snapshot: projectSnapshot(state, { kind: 'staff' }, nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/venues/:id/slots/:slotId/walk-in
  const walkInMatch = /^\/api\/venues\/([^/]+)\/slots\/([^/]+)\/walk-in$/.exec(pathname);
  if (method === 'POST' && walkInMatch) {
    const venueId = decodeURIComponent(walkInMatch[1]);
    const slotId = decodeURIComponent(walkInMatch[2]);
    const res = occupySlotWalkInState(state, venueId, slotId, body.groupSize, nowMs);
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        booking: res.booking,
        snapshot: projectSnapshot(state, { kind: 'staff' }, nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // DELETE /api/venues/:id/slots/:slotId
  const delSlotMatch = /^\/api\/venues\/([^/]+)\/slots\/([^/]+)$/.exec(pathname);
  if (method === 'DELETE' && delSlotMatch) {
    const venueId = decodeURIComponent(delSlotMatch[1]);
    const slotId = decodeURIComponent(delSlotMatch[2]);
    const res = deleteVenueSlotInState(state, venueId, slotId, nowMs);
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        venue: res.venue,
        snapshot: projectSnapshot(state, { kind: 'staff' }, nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // PATCH /api/venues/:id
  const patchVenueMatch = /^\/api\/venues\/([^/]+)$/.exec(pathname);
  if (method === 'PATCH' && patchVenueMatch) {
    const venueId = decodeURIComponent(patchVenueMatch[1]);
    const res = patchVenueInState(state, venueId, body as VenuePatchPayload, nowMs);
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        venue: res.venue,
        snapshot: projectSnapshot(state, { kind: 'staff' }, nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/routes
  if (method === 'POST' && pathname === '/api/routes') {
    const res = createActiveRouteInState(
      state,
      {
        clientId: String(body.clientId ?? ''),
        groupSize: Number(body.groupSize ?? 1),
        stopVenueIds: Array.isArray(body.stopVenueIds)
          ? body.stopVenueIds.map(String)
          : [],
        originId: (body.originId as FestivalZoneId) ?? 'ENTRY_QR',
        nextStage: asStageOrNull(body.nextStage),
        usableBudgetMinutes: asNumberOrNull(body.usableBudgetMinutes),
        windowId: typeof body.windowId === 'string' ? body.windowId : null,
        windowStartHHMM:
          typeof body.windowStartHHMM === 'string' ? body.windowStartHHMM : null,
        targetArrivalHHMM:
          typeof body.targetArrivalHHMM === 'string' ? body.targetArrivalHHMM : null,
      },
      nowMs,
    );
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        route: res.route,
        snapshot: projectSnapshot(state, scopeForClient(body.clientId), nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/routes/:passCode/reroute
  const rerouteMatch = /^\/api\/routes\/([^/]+)\/reroute$/.exec(pathname);
  if (method === 'POST' && rerouteMatch) {
    const passCode = decodeURIComponent(rerouteMatch[1]);
    const res = rerouteActiveRouteInState(
      state,
      passCode,
      {
        clientId: String(body.clientId ?? ''),
        oldVenueId: String(body.oldVenueId ?? ''),
        newVenueId: String(body.newVenueId ?? ''),
      },
      nowMs,
    );
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        route: res.route,
        oldPassCode: res.oldPassCode,
        snapshot: projectSnapshot(state, scopeForClient(body.clientId), nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/routes/:passCode/cancel
  const cancelRouteMatch = /^\/api\/routes\/([^/]+)\/cancel$/.exec(pathname);
  if (method === 'POST' && cancelRouteMatch) {
    const passCode = decodeURIComponent(cancelRouteMatch[1]);
    const res = cancelActiveRouteInState(state, passCode, String(body.clientId ?? ''), nowMs);
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        route: res.route,
        snapshot: projectSnapshot(state, scopeForClient(body.clientId), nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/slots/book
  if (method === 'POST' && pathname === '/api/slots/book') {
    const res = bookSlotDirectInState(
      state,
      {
        clientId: String(body.clientId ?? ''),
        venueId: String(body.venueId ?? ''),
        slotId: String(body.slotId ?? ''),
        groupSize: Number(body.groupSize ?? 1),
        currentZone: (body.currentZone as FestivalZoneId) ?? 'ENTRY_QR',
        availableFromMinutes:
          asNumberOrNull(body.availableFromMinutes) ?? state.festivalClockMinutes,
        nextStage: asStageOrNull(body.nextStage),
        targetStageArrivalMinutes: asNumberOrNull(body.targetStageArrivalMinutes),
        openToEarlier: Boolean(body.openToEarlier),
      },
      nowMs,
    );
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        booking: res.booking,
        snapshot: projectSnapshot(state, scopeForClient(body.clientId), nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // PATCH /api/slots/bookings/:bookingId
  const patchBookingMatch = /^\/api\/slots\/bookings\/([^/]+)$/.exec(pathname);
  if (method === 'PATCH' && patchBookingMatch) {
    const bookingId = decodeURIComponent(patchBookingMatch[1]);
    const res = updateSlotBookingInState(
      state,
      bookingId,
      {
        clientId: String(body.clientId ?? ''),
        openToEarlier:
          body.openToEarlier !== undefined ? Boolean(body.openToEarlier) : undefined,
        currentZone:
          typeof body.currentZone === 'string'
            ? (body.currentZone as FestivalZoneId)
            : undefined,
      },
      nowMs,
    );
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        booking: res.booking,
        snapshot: projectSnapshot(state, scopeForClient(body.clientId), nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/slots/bookings/:bookingId/cancel
  const cancelBookingMatch = /^\/api\/slots\/bookings\/([^/]+)\/cancel$/.exec(pathname);
  if (method === 'POST' && cancelBookingMatch) {
    const bookingId = decodeURIComponent(cancelBookingMatch[1]);
    const isStaff = body.role === 'staff';
    const res = cancelSlotBookingInState(
      state,
      bookingId,
      isStaff
        ? { role: 'staff' }
        : { role: 'client', clientId: String(body.clientId ?? '') },
      nowMs,
    );
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        booking: res.booking,
        triggeredOffers: res.triggeredOffers,
        snapshot: projectSnapshot(
          state,
          isStaff ? { kind: 'staff' } : scopeForClient(body.clientId),
          nowMs,
        ),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/slots/standby
  if (method === 'POST' && pathname === '/api/slots/standby') {
    const res = joinSlotStandbyInState(
      state,
      {
        clientId: String(body.clientId ?? ''),
        venueId: String(body.venueId ?? ''),
        groupSize: Number(body.groupSize ?? 1),
        originZone: (body.originZone as FestivalZoneId) ?? 'ENTRY_QR',
        availableFromMinutes:
          asNumberOrNull(body.availableFromMinutes) ?? state.festivalClockMinutes,
        nextStage: asStageOrNull(body.nextStage),
        targetStageArrivalMinutes: asNumberOrNull(body.targetStageArrivalMinutes),
        compatibleSlotIds: Array.isArray(body.compatibleSlotIds)
          ? body.compatibleSlotIds.map(String)
          : undefined,
      },
      nowMs,
    );
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        standbyRequest: res.standbyRequest,
        triggeredOffers: res.triggeredOffers,
        snapshot: projectSnapshot(state, scopeForClient(body.clientId), nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/slots/standby/:requestId/cancel
  const cancelStandbyMatch = /^\/api\/slots\/standby\/([^/]+)\/cancel$/.exec(pathname);
  if (method === 'POST' && cancelStandbyMatch) {
    const requestId = decodeURIComponent(cancelStandbyMatch[1]);
    const res = cancelSlotStandbyInState(state, requestId, String(body.clientId ?? ''), nowMs);
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: false,
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        standbyRequest: res.standbyRequest,
        snapshot: projectSnapshot(state, scopeForClient(body.clientId), nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/swaps/:offerId/respond
  const respondOfferMatch = /^\/api\/swaps\/([^/]+)\/respond$/.exec(pathname);
  if (method === 'POST' && respondOfferMatch) {
    const offerId = decodeURIComponent(respondOfferMatch[1]);
    const res = respondToSwapOfferInState(
      state,
      offerId,
      {
        clientId: String(body.clientId ?? ''),
        accept: Boolean(body.accept),
      },
      nowMs,
    );
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: { error: res.error },
        mutated: Boolean(res.stateMutated),
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        offer: res.offer,
        committed: res.committed,
        messageRo: res.messageRo,
        newBooking: res.newBooking,
        snapshot: projectSnapshot(state, scopeForClient(body.clientId), nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  // POST /api/checkin
  if (method === 'POST' && pathname === '/api/checkin') {
    const res = verifyCheckInInState(
      state,
      {
        venueId: String(body.venueId ?? ''),
        passCode: String(body.passCode ?? ''),
        presentCount: asNumberOrNull(body.presentCount) ?? undefined,
      },
      nowMs,
    );
    if (!res.ok) {
      return {
        handled: true,
        status: res.status,
        payload: {
          error: res.error,
          snapshot: res.stateMutated
            ? projectSnapshot(state, { kind: 'staff' }, nowMs)
            : undefined,
        },
        mutated: Boolean(res.stateMutated),
        nextState: state,
      };
    }
    return {
      handled: true,
      status: 200,
      payload: {
        kind: res.kind,
        passCode: res.passCode,
        bookedSize: res.bookedSize,
        presentCount: res.presentCount,
        messageRo: res.messageRo,
        snapshot: projectSnapshot(state, { kind: 'staff' }, nowMs),
      },
      mutated: true,
      nextState: state,
    };
  }

  return {
    handled: false,
    status: 404,
    payload: { error: 'Endpoint necunoscut.' },
    mutated: false,
    nextState: state,
  };
}
