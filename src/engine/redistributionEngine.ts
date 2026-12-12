import { formatHHMM } from '@/data/festivalMapGeo';
import {
  evaluateAllOptionsForGroup,
  evaluateQueueVenueForGroup,
  evaluateSlotForGroup,
  getSlotRemainingCapacity,
} from '@/engine/routingSolver';
import type {
  AuditLogEntry,
  Booking,
  FanGroup,
  FestivalState,
  MapZone,
  StageShow,
  StandbyRequest,
  SwapOffer,
  VenueConfig,
  VenueSlot,
} from '@/types/festival';

function nextId(prefix: string, counter: number): string {
  return `${prefix}-${counter}-${Math.random().toString(36).slice(2, 6)}`;
}

function generatePassCode(state: FestivalState, startMinutes: number): string {
  const suffix = String((state.bookings.length + 17) * 37).slice(-2);
  return `SR-${formatHHMM(startMinutes).replace(':', '')}-${suffix}`;
}

function appendAudit(
  state: FestivalState,
  kind: AuditLogEntry['kind'],
  title: string,
  detail: string,
): AuditLogEntry[] {
  const entry: AuditLogEntry = {
    id: nextId('audit', state.auditLog.length + 1),
    timestampMinutes: state.clockMinutes,
    kind,
    title,
    detail,
  };
  return [entry, ...state.auditLog].slice(0, 80);
}

function matchesStandbyTarget(
  req: StandbyRequest,
  venue: VenueConfig,
): boolean {
  if (req.targetVenueId && req.targetVenueId === venue.id) return true;
  if (req.pairGroup && venue.pairGroup && req.pairGroup === venue.pairGroup) return true;
  if (!req.targetVenueId && !req.pairGroup) {
    return req.preferredCategory === 'all' || req.preferredCategory === venue.category;
  }
  return false;
}

/**
 * Re-checks all pending offers against current clock, venue telemetry, and concert schedule.
 * Automatically withdraws offers that would now cause a group to miss check-in or their concert,
 * keeping original bookings 100% intact.
 */
export function revalidatePendingOffers(inputState: FestivalState): FestivalState {
  let state = { ...inputState };
  let offersChanged = false;
  let auditLog = state.auditLog;
  const updatedStandby = [...state.standbyRequests];

  const updatedOffers = state.offers.map((offer): SwapOffer => {
    if (offer.status !== 'pending') return offer;

    if (state.clockMinutes > offer.expiresAtMinutes) {
      offersChanged = true;
      const reqIdx = updatedStandby.findIndex((r) => r.id === offer.standbyRequestId);
      if (reqIdx >= 0 && updatedStandby[reqIdx].status === 'offered') {
        updatedStandby[reqIdx] = { ...updatedStandby[reqIdx], status: 'waiting' };
      }
      const reason = `Oferta a expirat la ${formatHHMM(offer.expiresAtMinutes)}. Rezervarea inițială rămâne neschimbată.`;
      auditLog = appendAudit(state, 'offer-withdrawn', 'Ofertă expirată fără modificare', reason);
      return {
        ...offer,
        status: 'expired',
        resolutionReason: reason,
      };
    }

    const standbyGroup = state.groups.find((g) => g.id === offer.standbyGroupId);
    const targetVenue = state.venues.find((v) => v.id === offer.targetVenueId);
    if (!standbyGroup || !targetVenue) return offer;

    // Validate standby group's proposed slot/venue
    const standbyEval = offer.targetSlotId
      ? (() => {
          const slot = state.slots.find((s) => s.id === offer.targetSlotId);
          return slot
            ? evaluateSlotForGroup(state, standbyGroup, targetVenue, slot, {
                ignoreBookingId: offer.moverBookingId,
              })
            : undefined;
        })()
      : evaluateQueueVenueForGroup(state, standbyGroup, targetVenue);

    if (!standbyEval || standbyEval.availability !== 'bookable-now') {
      offersChanged = true;
      const reqIdx = updatedStandby.findIndex((r) => r.id === offer.standbyRequestId);
      if (reqIdx >= 0 && updatedStandby[reqIdx].status === 'offered') {
        updatedStandby[reqIdx] = { ...updatedStandby[reqIdx], status: 'waiting' };
      }
      const blocker = standbyEval?.reasons[0] ?? 'Constrângerile de timp nu mai sunt îndeplinite.';
      const reason = `Ofertă retrasă automat pentru ${standbyGroup.name}: ${blocker} Rezervarea existentă rămâne protejată.`;
      auditLog = appendAudit(
        state,
        'offer-withdrawn',
        'Ofertă retrasă (protecție orar concert)',
        reason,
      );
      return {
        ...offer,
        status: 'withdrawn-schedule-conflict',
        resolutionReason: reason,
      };
    }

    // If two-group swap, also re-check mover group's proposed early slot
    if (offer.kind === 'two-group-swap' && offer.moverGroupId && offer.openedSlotId) {
      const moverGroup = state.groups.find((g) => g.id === offer.moverGroupId);
      const openedVenue = state.venues.find((v) => v.id === offer.openedVenueId);
      const openedSlot = state.slots.find((s) => s.id === offer.openedSlotId);
      const moverBooking = state.bookings.find((b) => b.id === offer.moverBookingId);

      if (!moverGroup || !openedVenue || !openedSlot || moverBooking?.status !== 'active') {
        offersChanged = true;
        const reason = 'Rezervarea pereche nu mai este disponibilă pentru mutare.';
        return {
          ...offer,
          status: 'withdrawn-schedule-conflict',
          resolutionReason: reason,
        };
      }

      const moverEval = evaluateSlotForGroup(state, moverGroup, openedVenue, openedSlot);
      if (moverEval.availability !== 'bookable-now') {
        offersChanged = true;
        const reqIdx = updatedStandby.findIndex((r) => r.id === offer.standbyRequestId);
        if (reqIdx >= 0 && updatedStandby[reqIdx].status === 'offered') {
          updatedStandby[reqIdx] = { ...updatedStandby[reqIdx], status: 'waiting' };
        }
        const blocker = moverEval.reasons[0] ?? 'Nu mai ajunge la timp la noul slot.';
        const reason = `Ofertă retrasă: ${moverGroup.name} nu mai poate prelua slotul devreme (${blocker}). Biletul lor inițial rămâne valid.`;
        auditLog = appendAudit(
          state,
          'offer-withdrawn',
          'Swap retras (protecție grup flexibil)',
          reason,
        );
        return {
          ...offer,
          status: 'withdrawn-schedule-conflict',
          resolutionReason: reason,
        };
      }
    }

    return offer;
  });

  if (!offersChanged) return state;
  state = {
    ...state,
    offers: updatedOffers,
    standbyRequests: updatedStandby,
    auditLog,
  };
  return state;
}

/**
 * Core SetRoute Redistribution Engine:
 * 1. Revalidates active pending offers.
 * 2. Tries direct standby match (oldest waiting compatible group) for any open capacity.
 * 3. If no standby group can use an open slot directly, searches for a 1-hop voluntary move
 *    from an already-booked flexible group whose freed slot fits a waiting standby group.
 */
export function runRedistribution(inputState: FestivalState): FestivalState {
  let state = revalidatePendingOffers(inputState);

  const waitingRequests = state.standbyRequests
    .filter((r) => r.status === 'waiting')
    .sort((a, b) => a.createdAtMinutes - b.createdAtMinutes);

  if (waitingRequests.length === 0) return state;

  const lockedOpenSlotIds = new Set(
    state.offers
      .filter((o) => o.status === 'pending' && o.openedSlotId)
      .map((o) => o.openedSlotId as string),
  );

  let offers = [...state.offers];
  let standbyRequests = [...state.standbyRequests];
  let auditLog = state.auditLog;

  // Check slot-based openings first
  const openSlots = state.slots
    .filter((slot) => !lockedOpenSlotIds.has(slot.id) && getSlotRemainingCapacity(state, slot) > 0)
    .sort((a, b) => a.startMinutes - b.startMinutes);

  for (const openedSlot of openSlots) {
    const openedVenue = state.venues.find((v) => v.id === openedSlot.venueId);
    if (!openedVenue || !openedVenue.isOpen) continue;
    const freePlaces = getSlotRemainingCapacity(state, openedSlot);

    // Priority 1: Direct standby match (oldest compatible waiting request)
    let matchedDirectly = false;
    for (const req of waitingRequests) {
      const currentReq = standbyRequests.find((r) => r.id === req.id);
      if (!currentReq || currentReq.status !== 'waiting') continue;
      if (req.partySize > freePlaces) continue;
      if (!matchesStandbyTarget(req, openedVenue)) continue;

      const standbyGroup = state.groups.find((g) => g.id === req.groupId);
      if (!standbyGroup) continue;

      const directEval = evaluateSlotForGroup(state, standbyGroup, openedVenue, openedSlot);
      if (directEval.availability === 'bookable-now') {
        const offerId = nextId('offer', offers.length + 1);
        const offer: SwapOffer = {
          id: offerId,
          kind: 'direct-standby',
          status: 'pending',
          createdAtMinutes: state.clockMinutes,
          expiresAtMinutes: state.clockMinutes + 10,
          openedVenueId: openedVenue.id,
          openedSlotId: openedSlot.id,
          moverAccepted: true,
          standbyRequestId: req.id,
          standbyGroupId: standbyGroup.id,
          targetVenueId: openedVenue.id,
          targetSlotId: openedSlot.id,
          standbyAccepted: false,
          standbySummary: `${openedVenue.name} (${formatHHMM(openedSlot.startMinutes)}–${formatHHMM(openedSlot.endMinutes)}) s-a eliberat direct pentru toți ${standbyGroup.size}. ${directEval.summaryLine}`,
        };
        offers = [offer, ...offers];
        standbyRequests = standbyRequests.map((r) =>
          r.id === req.id ? { ...r, status: 'offered' } : r,
        );
        auditLog = appendAudit(
          state,
          'offer-created',
          `Ofertă directă din standby → ${standbyGroup.name}`,
          offer.standbySummary,
        );
        matchedDirectly = true;
        break;
      }
    }

    if (matchedDirectly) continue;

    // Priority 2: 1-hop voluntary move from an active flexible booking
    const activeFlexibleBookings = state.bookings.filter((b) => {
      if (b.status !== 'active' || !b.slotId || b.slotId === openedSlot.id) return false;
      const grp = state.groups.find((g) => g.id === b.groupId);
      if (!grp || !grp.flexibleForEarlierMove) return false;
      if (grp.size > freePlaces) return false;
      const bookedVenue = state.venues.find((v) => v.id === b.venueId);
      if (!bookedVenue) return false;
      const sameFamily =
        bookedVenue.id === openedVenue.id ||
        (Boolean(bookedVenue.pairGroup) && bookedVenue.pairGroup === openedVenue.pairGroup);
      // Voluntary move makes sense when the newly opened slot starts earlier than their current booking
      return sameFamily && openedSlot.startMinutes < b.startMinutes;
    });

    for (const candidateBooking of activeFlexibleBookings) {
      const moverGroup = state.groups.find((g) => g.id === candidateBooking.groupId);
      const freedVenue = state.venues.find((v) => v.id === candidateBooking.venueId);
      const freedSlot = state.slots.find((s) => s.id === candidateBooking.slotId);
      if (!moverGroup || !freedVenue || !freedSlot) continue;

      const moverEval = evaluateSlotForGroup(state, moverGroup, openedVenue, openedSlot);
      if (moverEval.availability !== 'bookable-now') continue;

      // Check if freeing candidateBooking's slot rescues a waiting standby group!
      let matchedSwap = false;
      for (const req of waitingRequests) {
        const currentReq = standbyRequests.find((r) => r.id === req.id);
        if (!currentReq || currentReq.status !== 'waiting') continue;
        if (!matchesStandbyTarget(req, freedVenue)) continue;

        const standbyGroup = state.groups.find((g) => g.id === req.groupId);
        if (!standbyGroup || standbyGroup.id === moverGroup.id) continue;

        const standbyEval = evaluateSlotForGroup(state, standbyGroup, freedVenue, freedSlot, {
          ignoreBookingId: candidateBooking.id,
        });

        if (standbyEval.availability === 'bookable-now') {
          const earlierDelta = candidateBooking.startMinutes - openedSlot.startMinutes;
          const offer: SwapOffer = {
            id: nextId('offer', offers.length + 1),
            kind: 'two-group-swap',
            status: 'pending',
            createdAtMinutes: state.clockMinutes,
            expiresAtMinutes: state.clockMinutes + 10,
            openedVenueId: openedVenue.id,
            openedSlotId: openedSlot.id,
            moverGroupId: moverGroup.id,
            moverBookingId: candidateBooking.id,
            moverAccepted: false,
            standbyRequestId: req.id,
            standbyGroupId: standbyGroup.id,
            targetVenueId: freedVenue.id,
            targetSlotId: freedSlot.id,
            standbyAccepted: false,
            moverSummary: `Intri cu ${earlierDelta} min mai devreme la ${openedVenue.name} (${formatHHMM(openedSlot.startMinutes)}–${formatHHMM(openedSlot.endMinutes)}), la ${moverEval.walkToVenueMinutes} min de mers. Biletul tău actual (${candidateBooking.passCode}) rămâne activ până acceptă ambele grupuri.`,
            standbySummary: `Prin mutarea voluntară a grupului ${moverGroup.name} mai devreme, primești ${freedVenue.name} (${formatHHMM(freedSlot.startMinutes)}–${formatHHMM(freedSlot.endMinutes)}). ${standbyEval.summaryLine}`,
          };

          offers = [offer, ...offers];
          standbyRequests = standbyRequests.map((r) =>
            r.id === req.id ? { ...r, status: 'offered' } : r,
          );
          auditLog = appendAudit(
            state,
            'offer-created',
            `Rocadă voluntară propusă: ${moverGroup.name} ⇄ ${standbyGroup.name}`,
            `${moverGroup.name} poate trece la ${openedVenue.name} ${formatHHMM(openedSlot.startMinutes)} (-${earlierDelta}m), eliberând ${freedVenue.name} ${formatHHMM(freedSlot.startMinutes)} pentru ${standbyGroup.name}.`,
          );
          matchedSwap = true;
          break;
        }
      }

      if (matchedSwap) break;
    }
  }

  // Also check queue/restaurant openings for waiting restaurant standby requests
  for (const venue of state.venues) {
    if (venue.mode !== 'queue' || !venue.isOpen || venue.openSeats <= 0) continue;
    const hasPendingForVenue = offers.some(
      (o) => o.status === 'pending' && o.targetVenueId === venue.id && !o.targetSlotId,
    );
    if (hasPendingForVenue) continue;

    for (const req of waitingRequests) {
      const currentReq = standbyRequests.find((r) => r.id === req.id);
      if (!currentReq || currentReq.status !== 'waiting') continue;
      if (req.partySize > venue.openSeats) continue;
      if (!matchesStandbyTarget(req, venue)) continue;

      const standbyGroup = state.groups.find((g) => g.id === req.groupId);
      if (!standbyGroup) continue;

      const qEval = evaluateQueueVenueForGroup(state, standbyGroup, venue);
      if (qEval.availability === 'bookable-now') {
        const offer: SwapOffer = {
          id: nextId('offer', offers.length + 1),
          kind: 'direct-standby',
          status: 'pending',
          createdAtMinutes: state.clockMinutes,
          expiresAtMinutes: state.clockMinutes + 10,
          openedVenueId: venue.id,
          moverAccepted: true,
          standbyRequestId: req.id,
          standbyGroupId: standbyGroup.id,
          targetVenueId: venue.id,
          standbyAccepted: false,
          standbySummary: `S-au eliberat locuri la ${venue.name} pentru toți ${standbyGroup.size}. ${qEval.summaryLine}`,
        };
        offers = [offer, ...offers];
        standbyRequests = standbyRequests.map((r) =>
          r.id === req.id ? { ...r, status: 'offered' } : r,
        );
        auditLog = appendAudit(
          state,
          'offer-created',
          `Locuri libere la ${venue.name} → ${standbyGroup.name}`,
          offer.standbySummary,
        );
        break;
      }
    }
  }

  return {
    ...state,
    offers,
    standbyRequests,
    auditLog,
  };
}

export function createBookingFromOption(
  inputState: FestivalState,
  groupId: string,
  optionId: string,
): FestivalState {
  const group = inputState.groups.find((g) => g.id === groupId);
  if (!group) return inputState;

  const options = evaluateAllOptionsForGroup(inputState, group);
  const chosen = options.find((o) => o.id === optionId);
  if (!chosen || chosen.availability !== 'bookable-now') return inputState;

  const passCode = generatePassCode(inputState, chosen.activityStartMinutes);
  const newBooking: Booking = {
    id: nextId('booking', inputState.bookings.length + 1),
    passCode,
    groupId: group.id,
    venueId: chosen.venueId,
    slotId: chosen.slotId,
    partySize: group.size,
    startMinutes: chosen.activityStartMinutes,
    endMinutes: chosen.activityEndMinutes,
    cutoffMinutes: chosen.cutoffMinutes,
    status: 'active',
    source: 'direct',
    createdAtMinutes: inputState.clockMinutes,
  };

  const venues =
    chosen.mode === 'queue'
      ? inputState.venues.map((v) =>
          v.id === chosen.venueId
            ? { ...v, openSeats: Math.max(0, v.openSeats - group.size) }
            : v,
        )
      : inputState.venues;

  const auditLog = appendAudit(
    inputState,
    'booking',
    `Rezervare confirmată: ${group.name} (${passCode})`,
    `${chosen.venueName} pentru ${group.size} persoane.`,
  );

  return {
    ...inputState,
    venues,
    bookings: [newBooking, ...inputState.bookings],
    auditLog,
  };
}

export function joinStandbyQueue(
  inputState: FestivalState,
  groupId: string,
  targetVenueId?: string,
): FestivalState {
  const group = inputState.groups.find((g) => g.id === groupId);
  if (!group) return inputState;

  const venue = targetVenueId
    ? inputState.venues.find((v) => v.id === targetVenueId)
    : undefined;

  const existing = inputState.standbyRequests.find(
    (r) =>
      r.groupId === groupId &&
      (r.status === 'waiting' || r.status === 'offered') &&
      r.targetVenueId === targetVenueId,
  );
  if (existing) return inputState;

  const request: StandbyRequest = {
    id: nextId('standby', inputState.standbyRequests.length + 1),
    groupId,
    targetVenueId: venue?.pairGroup ? undefined : targetVenueId,
    pairGroup: venue?.pairGroup,
    preferredCategory: venue?.category ?? group.preferredCategory,
    partySize: group.size,
    createdAtMinutes: inputState.clockMinutes,
    status: 'waiting',
  };

  const label = venue?.pairGroup
    ? `${venue.name} (+ standul pereche)`
    : (venue?.name ?? 'orice locație compatibilă');

  const nextState: FestivalState = {
    ...inputState,
    standbyRequests: [...inputState.standbyRequests, request],
    auditLog: appendAudit(
      inputState,
      'info',
      `${group.name} a intrat în Standby (${group.size} locuri)`,
      `Monitorizează ${label} cu încadrare la concert.`,
    ),
  };

  return runRedistribution(nextState);
}

export function cancelExistingBooking(
  inputState: FestivalState,
  bookingId: string,
  actor = 'Operator',
): FestivalState {
  const target = inputState.bookings.find((b) => b.id === bookingId);
  if (!target || target.status !== 'active') return inputState;

  const group = inputState.groups.find((g) => g.id === target.groupId);
  const venue = inputState.venues.find((v) => v.id === target.venueId);

  const bookings = inputState.bookings.map((b) =>
    b.id === bookingId ? { ...b, status: 'cancelled' as const } : b,
  );

  const venues =
    venue && venue.mode === 'queue'
      ? inputState.venues.map((v) =>
          v.id === venue.id
            ? { ...v, openSeats: Math.min(v.totalSeats, v.openSeats + target.partySize) }
            : v,
        )
      : inputState.venues;

  const stateAfterCancel: FestivalState = {
    ...inputState,
    venues,
    bookings,
    auditLog: appendAudit(
      inputState,
      'cancellation',
      `Anulare rezervare: ${group?.name ?? target.groupId}`,
      `${actor} a eliberat ${target.partySize} locuri la ${venue?.name ?? target.venueId} (${formatHHMM(target.startMinutes)}–${formatHHMM(target.endMinutes)}).`,
    ),
  };

  return runRedistribution(stateAfterCancel);
}

export function respondToSwapOffer(
  inputState: FestivalState,
  offerId: string,
  party: 'mover' | 'standby',
  accept: boolean,
): FestivalState {
  // Always revalidate schedule constraints right before processing response!
  const validatedState = revalidatePendingOffers(inputState);
  const offer = validatedState.offers.find((o) => o.id === offerId);
  if (!offer || offer.status !== 'pending') return validatedState;

  const standbyGroup = validatedState.groups.find((g) => g.id === offer.standbyGroupId);
  const moverGroup = offer.moverGroupId
    ? validatedState.groups.find((g) => g.id === offer.moverGroupId)
    : undefined;

  if (!accept) {
    const actorName =
      party === 'mover' ? (moverGroup?.name ?? 'Grupul rezervat') : (standbyGroup?.name ?? 'Grupul din standby');
    const reason = `${actorName} a refuzat oferta. Rezervarea inițială rămâne 100% neschimbată.`;
    const offers = validatedState.offers.map((o) =>
      o.id === offerId ? { ...o, status: 'declined' as const, resolutionReason: reason } : o,
    );
    const standbyRequests = validatedState.standbyRequests.map((r) =>
      r.id === offer.standbyRequestId ? { ...r, status: 'waiting' as const } : r,
    );
    return {
      ...validatedState,
      offers,
      standbyRequests,
      auditLog: appendAudit(validatedState, 'offer-withdrawn', 'Ofertă refuzată (fără modificări)', reason),
    };
  }

  const nextMoverAccepted = party === 'mover' ? true : offer.moverAccepted;
  const nextStandbyAccepted = party === 'standby' ? true : offer.standbyAccepted;

  if (!nextMoverAccepted || !nextStandbyAccepted) {
    const whoAccepted =
      party === 'mover' ? (moverGroup?.name ?? 'Grupul rezervat') : (standbyGroup?.name ?? 'Grupul din standby');
    const offers = validatedState.offers.map((o) =>
      o.id === offerId
        ? { ...o, moverAccepted: nextMoverAccepted, standbyAccepted: nextStandbyAccepted }
        : o,
    );
    return {
      ...validatedState,
      offers,
      auditLog: appendAudit(
        validatedState,
        'offer-accepted',
        `Acord parțial înregistrat (${whoAccepted})`,
        'Biletul original rămâne neschimbat până la confirmarea ambelor grupuri.',
      ),
    };
  }

  // BOTH ACCEPTED -> Atomic Commit!
  if (!standbyGroup) return validatedState;
  const targetVenue = validatedState.venues.find((v) => v.id === offer.targetVenueId);
  if (!targetVenue) return validatedState;

  let bookings = [...validatedState.bookings];
  let venues = [...validatedState.venues];

  if (offer.kind === 'two-group-swap' && moverGroup && offer.moverBookingId && offer.openedSlotId) {
    const openedVenue = validatedState.venues.find((v) => v.id === offer.openedVenueId);
    const openedSlot = validatedState.slots.find((s) => s.id === offer.openedSlotId);
    const freedSlot = validatedState.slots.find((s) => s.id === offer.targetSlotId);
    if (!openedVenue || !openedSlot || !freedSlot) return validatedState;

    // Replace mover's old booking and issue two fresh passes atomically
    bookings = bookings.map((b) =>
      b.id === offer.moverBookingId ? { ...b, status: 'cancelled' as const } : b,
    );

    const moverNewPass = generatePassCode(validatedState, openedSlot.startMinutes);
    const moverBookingNew: Booking = {
      id: nextId('booking', bookings.length + 1),
      passCode: moverNewPass,
      groupId: moverGroup.id,
      venueId: openedVenue.id,
      slotId: openedSlot.id,
      partySize: moverGroup.size,
      startMinutes: openedSlot.startMinutes,
      endMinutes: openedSlot.endMinutes,
      cutoffMinutes: openedSlot.startMinutes - openedVenue.cutoffMinutesBefore,
      status: 'active',
      source: 'voluntary-swap',
      createdAtMinutes: validatedState.clockMinutes,
    };

    const standbyNewPass = `SR-${formatHHMM(freedSlot.startMinutes).replace(':', '')}-${String(
      (bookings.length + 29) * 19,
    ).slice(-2)}`;
    const standbyBookingNew: Booking = {
      id: nextId('booking', bookings.length + 2),
      passCode: standbyNewPass,
      groupId: standbyGroup.id,
      venueId: targetVenue.id,
      slotId: freedSlot.id,
      partySize: standbyGroup.size,
      startMinutes: freedSlot.startMinutes,
      endMinutes: freedSlot.endMinutes,
      cutoffMinutes: freedSlot.startMinutes - targetVenue.cutoffMinutesBefore,
      status: 'active',
      source: 'voluntary-swap',
      createdAtMinutes: validatedState.clockMinutes,
    };

    bookings = [standbyBookingNew, moverBookingNew, ...bookings];

    const offers = validatedState.offers.map((o) =>
      o.id === offerId
        ? {
            ...o,
            moverAccepted: true,
            standbyAccepted: true,
            status: 'completed' as const,
            resolutionReason: `Ambele grupuri au confirmat. Emise simultan pass-urile ${moverNewPass} și ${standbyNewPass}.`,
          }
        : o,
    );
    const standbyRequests = validatedState.standbyRequests.map((r) =>
      r.id === offer.standbyRequestId ? { ...r, status: 'fulfilled' as const } : r,
    );

    return {
      ...validatedState,
      bookings,
      offers,
      standbyRequests,
      auditLog: appendAudit(
        validatedState,
        'swap-committed',
        `Swap atomic finalizat: ${moverGroup.name} & ${standbyGroup.name}`,
        `${moverGroup.name} → ${openedVenue.name} ${formatHHMM(openedSlot.startMinutes)} (${moverNewPass}); ${standbyGroup.name} → ${targetVenue.name} ${formatHHMM(freedSlot.startMinutes)} (${standbyNewPass}).`,
      ),
    };
  }

  // Direct standby commit
  const targetSlot = offer.targetSlotId
    ? validatedState.slots.find((s) => s.id === offer.targetSlotId)
    : undefined;

  const startMin = targetSlot
    ? targetSlot.startMinutes
    : validatedState.clockMinutes + targetVenue.queueWaitMinutes;
  const endMin = targetSlot ? targetSlot.endMinutes : startMin + targetVenue.durationMinutes;
  const cutoffMin = targetSlot
    ? targetSlot.startMinutes - targetVenue.cutoffMinutesBefore
    : startMin;

  const newPass = generatePassCode(validatedState, startMin);
  const directBooking: Booking = {
    id: nextId('booking', bookings.length + 1),
    passCode: newPass,
    groupId: standbyGroup.id,
    venueId: targetVenue.id,
    slotId: targetSlot?.id,
    partySize: standbyGroup.size,
    startMinutes: startMin,
    endMinutes: endMin,
    cutoffMinutes: cutoffMin,
    status: 'active',
    source: 'standby-direct',
    createdAtMinutes: validatedState.clockMinutes,
  };

  if (targetVenue.mode === 'queue') {
    venues = venues.map((v) =>
      v.id === targetVenue.id
        ? { ...v, openSeats: Math.max(0, v.openSeats - standbyGroup.size) }
        : v,
    );
  }

  const offers = validatedState.offers.map((o) =>
    o.id === offerId
      ? {
          ...o,
          standbyAccepted: true,
          status: 'completed' as const,
          resolutionReason: `Rezervare emisă din standby (${newPass}).`,
        }
      : o,
  );
  const standbyRequests = validatedState.standbyRequests.map((r) =>
    r.id === offer.standbyRequestId ? { ...r, status: 'fulfilled' as const } : r,
  );

  return {
    ...validatedState,
    venues,
    bookings: [directBooking, ...bookings],
    offers,
    standbyRequests,
    auditLog: appendAudit(
      validatedState,
      'swap-committed',
      `Loc alocat din standby: ${standbyGroup.name} (${newPass})`,
      `${targetVenue.name} (${formatHHMM(startMin)}–${formatHHMM(endMin)}) pentru ${standbyGroup.size} persoane.`,
    ),
  };
}

export function fillWithWalkIns(
  inputState: FestivalState,
  venueId: string,
  count: number,
  slotId?: string,
): FestivalState {
  if (count <= 0) return inputState;
  const venue = inputState.venues.find((v) => v.id === venueId);
  if (!venue) return inputState;

  if (venue.mode === 'slot') {
    const targetSlot =
      (slotId ? inputState.slots.find((s) => s.id === slotId) : undefined) ??
      inputState.slots.find(
        (s) => s.venueId === venueId && getSlotRemainingCapacity(inputState, s) > 0,
      );
    if (!targetSlot) return inputState;

    const free = getSlotRemainingCapacity(inputState, targetSlot);
    const added = Math.min(count, free);
    if (added <= 0) return inputState;

    const slots = inputState.slots.map((s) =>
      s.id === targetSlot.id ? { ...s, walkInCount: s.walkInCount + added } : s,
    );

    // Withdraw any pending offer that relied on this opened slot
    const offers = inputState.offers.map((o) =>
      o.status === 'pending' && o.openedSlotId === targetSlot.id
        ? {
            ...o,
            status: 'withdrawn-schedule-conflict' as const,
            resolutionReason: `${added} walk-ins eligibili la fața locului au ocupat direct ${venue.name}. Mutarea nu mai adaugă vizite noi.`,
          }
        : o,
    );

    const withdrawnReqIds = new Set(
      offers
        .filter((o) => o.openedSlotId === targetSlot.id && o.status === 'withdrawn-schedule-conflict')
        .map((o) => o.standbyRequestId),
    );
    const standbyRequests = inputState.standbyRequests.map((r) =>
      withdrawnReqIds.has(r.id) && r.status === 'offered' ? { ...r, status: 'waiting' as const } : r,
    );

    return runRedistribution({
      ...inputState,
      slots,
      offers,
      standbyRequests,
      auditLog: appendAudit(
        inputState,
        'walk-in',
        `${added} walk-ins au ocupat direct ${venue.name}`,
        `Sesiunea ${formatHHMM(targetSlot.startMinutes)} s-a umplut direct de la coadă (0 vizite suplimentare revendicate din swap).`,
      ),
    });
  }

  // Queue/restaurant walk-ins reduce open seats and increase queue wait slightly
  const taken = Math.min(count, venue.openSeats);
  const venues = inputState.venues.map((v) =>
    v.id === venueId
      ? {
          ...v,
          openSeats: Math.max(0, v.openSeats - taken),
          waitingWalkIns: v.waitingWalkIns + Math.max(0, count - taken),
          queueWaitMinutes: v.queueWaitMinutes + Math.max(0, count - taken) * 3,
        }
      : v,
  );

  return runRedistribution({
    ...inputState,
    venues,
    auditLog: appendAudit(
      inputState,
      'walk-in',
      `${count} walk-ins sosiți la ${venue.name}`,
      `Locuri libere rămase: ${Math.max(0, venue.openSeats - taken)}.`,
    ),
  });
}

export function verifyPassCheckIn(
  inputState: FestivalState,
  rawCode: string,
  presentCountInput?: number,
): { state: FestivalState; accepted: boolean; duplicate: boolean; message: string } {
  const normalizedCode = rawCode.trim().toUpperCase();
  const booking = inputState.bookings.find(
    (b) => b.passCode.toUpperCase() === normalizedCode,
  );

  if (!booking) {
    const attempt = {
      id: nextId('checkin', inputState.checkIns.length + 1),
      passCode: normalizedCode || 'UNKNOWN',
      venueId: 'unknown',
      timestampMinutes: inputState.clockMinutes,
      bookedCount: 0,
      presentCount: 0,
      accepted: false,
      duplicate: false,
      note: 'Cod invalid sau inexistent.',
    };
    return {
      state: { ...inputState, checkIns: [attempt, ...inputState.checkIns] },
      accepted: false,
      duplicate: false,
      message: `Codul ${normalizedCode || 'introdus'} nu există în sistem.`,
    };
  }

  if (booking.status === 'cancelled') {
    const attempt = {
      id: nextId('checkin', inputState.checkIns.length + 1),
      passCode: booking.passCode,
      bookingId: booking.id,
      venueId: booking.venueId,
      timestampMinutes: inputState.clockMinutes,
      bookedCount: booking.partySize,
      presentCount: 0,
      accepted: false,
      duplicate: false,
      note: 'Pass anulat anterior (înlocuit sau retras).',
    };
    return {
      state: { ...inputState, checkIns: [attempt, ...inputState.checkIns] },
      accepted: false,
      duplicate: false,
      message: `Pass-ul ${booking.passCode} a fost anulat sau înlocuit printr-un swap.`,
    };
  }

  if (booking.status === 'checked-in') {
    const message = `Scanare dublă respinsă: ${booking.passCode} a fost deja validat la ${formatHHMM(
      booking.checkedInAtMinutes ?? inputState.clockMinutes,
    )} (${booking.verifiedPresentCount ?? booking.partySize} prezenți). Totalul rămâne neschimbat.`;
    const attempt = {
      id: nextId('checkin', inputState.checkIns.length + 1),
      passCode: booking.passCode,
      bookingId: booking.id,
      venueId: booking.venueId,
      timestampMinutes: inputState.clockMinutes,
      bookedCount: booking.partySize,
      presentCount: 0,
      accepted: false,
      duplicate: true,
      note: message,
    };
    return {
      state: {
        ...inputState,
        checkIns: [attempt, ...inputState.checkIns],
        auditLog: appendAudit(inputState, 'checkin', `Scanare repetată respinsă (${booking.passCode})`, message),
      },
      accepted: false,
      duplicate: true,
      message,
    };
  }

  const presentCount = Math.max(
    1,
    Math.min(booking.partySize, presentCountInput ?? booking.partySize),
  );
  const group = inputState.groups.find((g) => g.id === booking.groupId);
  const venue = inputState.venues.find((v) => v.id === booking.venueId);

  const bookings = inputState.bookings.map((b) =>
    b.id === booking.id
      ? {
          ...b,
          status: 'checked-in' as const,
          checkedInAtMinutes: inputState.clockMinutes,
          verifiedPresentCount: presentCount,
        }
      : b,
  );

  const message = `Check-in confirmat pentru ${group?.name ?? booking.groupId} la ${
    venue?.name ?? booking.venueId
  }: ${presentCount} prezenți din ${booking.partySize} rezervați.`;

  const attempt = {
    id: nextId('checkin', inputState.checkIns.length + 1),
    passCode: booking.passCode,
    bookingId: booking.id,
    venueId: booking.venueId,
    timestampMinutes: inputState.clockMinutes,
    bookedCount: booking.partySize,
    presentCount,
    accepted: true,
    duplicate: false,
    note: message,
  };

  return {
    state: {
      ...inputState,
      bookings,
      checkIns: [attempt, ...inputState.checkIns],
      auditLog: appendAudit(
        inputState,
        'checkin',
        `Check-in verificat: ${booking.passCode} (${presentCount}/${booking.partySize})`,
        message,
      ),
    },
    accepted: true,
    duplicate: false,
    message,
  };
}

export function setFestivalClock(inputState: FestivalState, clockMinutes: number): FestivalState {
  const next: FestivalState = {
    ...inputState,
    clockMinutes,
    auditLog: appendAudit(
      inputState,
      'telemetry-change',
      `Ceas festival actualizat la ${formatHHMM(clockMinutes)}`,
      'Toate cutoff-urile și ofertele active au fost re-verificate.',
    ),
  };
  return runRedistribution(next);
}

export function updateShowSchedule(
  inputState: FestivalState,
  showId: string,
  patch: Partial<Pick<StageShow, 'startMinutes' | 'endMinutes' | 'delayMinutes'>>,
): FestivalState {
  const show = inputState.shows.find((s) => s.id === showId);
  if (!show) return inputState;

  const updatedShow: StageShow = { ...show, ...patch };
  const shows = inputState.shows.map((s) => (s.id === showId ? updatedShow : s));

  const next: FestivalState = {
    ...inputState,
    shows,
    auditLog: appendAudit(
      inputState,
      'schedule-change',
      `Program scenă actualizat: ${updatedShow.artist}`,
      `Start ${formatHHMM(updatedShow.startMinutes)} – Final ${formatHHMM(updatedShow.endMinutes)}${
        updatedShow.delayMinutes ? ` (întârziere +${updatedShow.delayMinutes} min)` : ''
      }.`,
    ),
  };

  return runRedistribution(next);
}

export function updateVenueTelemetry(
  inputState: FestivalState,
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
): FestivalState {
  const venue = inputState.venues.find((v) => v.id === venueId);
  if (!venue) return inputState;

  const updated: VenueConfig = { ...venue, ...patch };
  const venues = inputState.venues.map((v) => (v.id === venueId ? updated : v));

  const next: FestivalState = {
    ...inputState,
    venues,
    auditLog: appendAudit(
      inputState,
      'telemetry-change',
      `Telemetrie actualizată: ${updated.name}`,
      updated.mode === 'queue'
        ? `Locuri libere: ${updated.openSeats}/${updated.totalSeats} · Coadă: ${updated.queueWaitMinutes} min · Durată: ${updated.durationMinutes} min.`
        : `Status: ${updated.isOpen ? 'Deschis' : 'Închis'} · Max grup: ${updated.maxGroupSize}.`,
    ),
  };

  return runRedistribution(next);
}

export function upsertFanGroup(inputState: FestivalState, group: FanGroup): FestivalState {
  const exists = inputState.groups.some((g) => g.id === group.id);
  const groups = exists
    ? inputState.groups.map((g) => (g.id === group.id ? group : g))
    : [group, ...inputState.groups];

  return runRedistribution({
    ...inputState,
    groups,
  });
}

export function addCustomVenueToFestival(
  inputState: FestivalState,
  params: {
    name: string;
    category: VenueConfig['category'];
    mode: VenueConfig['mode'];
    openSeats: number;
    queueWaitMinutes: number;
    durationMinutes: number;
    maxGroupSize: number;
    lng: number;
    lat: number;
  },
): FestivalState {
  const slug = `custom-${Date.now().toString(36)}`;
  const newZone: MapZone = {
    id: `zone-${slug}`,
    name: params.name,
    shortName: params.name,
    category: params.category,
    description: 'Custom venue added live from Organizer Simulator.',
    coordinates: { lng: params.lng, lat: params.lat },
    footprint: [
      [params.lng - 0.0003, params.lat - 0.00025],
      [params.lng + 0.0003, params.lat - 0.00025],
      [params.lng + 0.0003, params.lat + 0.00025],
      [params.lng - 0.0003, params.lat + 0.00025],
      [params.lng - 0.0003, params.lat - 0.00025],
    ],
    heightMeters: params.category === 'attraction' ? 18 : 8,
    colorHex: params.category === 'restaurant' ? '#0F766E' : '#2F5BD3',
  };

  const newVenue: VenueConfig = {
    id: `venue-${slug}`,
    zoneId: newZone.id,
    name: params.name,
    category: params.category,
    mode: params.mode,
    isOpen: true,
    maxGroupSize: params.maxGroupSize,
    cutoffMinutesBefore: params.mode === 'slot' ? 3 : 0,
    durationMinutes: params.durationMinutes,
    openSeats: params.openSeats,
    totalSeats: Math.max(params.openSeats, params.maxGroupSize * 3),
    queueWaitMinutes: params.queueWaitMinutes,
    waitingWalkIns: 0,
  };

  const extraSlots: VenueSlot[] =
    params.mode === 'slot'
      ? [
          {
            id: `slot-${slug}-1`,
            venueId: newVenue.id,
            startMinutes: inputState.clockMinutes + 20,
            endMinutes: inputState.clockMinutes + 20 + params.durationMinutes,
            capacity: params.maxGroupSize,
            walkInCount: 0,
          },
        ]
      : [];

  return runRedistribution({
    ...inputState,
    zones: [...inputState.zones, newZone],
    venues: [...inputState.venues, newVenue],
    slots: [...inputState.slots, ...extraSlots],
    auditLog: appendAudit(
      inputState,
      'telemetry-change',
      `Locație nouă adăugată pe hartă: ${params.name}`,
      `Categorie: ${params.category} · Coadă: ${params.queueWaitMinutes} min · Locuri: ${params.openSeats}.`,
    ),
  });
}

export function computeSponsorMetrics(state: FestivalState) {
  const activeOrCheckedBookings = state.bookings.filter((b) => b.status !== 'cancelled');
  const totalBookedPlaces = activeOrCheckedBookings.reduce((s, b) => s + b.partySize, 0);
  const verifiedVisits = state.bookings
    .filter((b) => b.status === 'checked-in')
    .reduce((s, b) => s + (b.verifiedPresentCount ?? b.partySize), 0);

  const standbyRecoveredBooked = activeOrCheckedBookings
    .filter((b) => b.source === 'standby-direct' || b.source === 'voluntary-swap')
    .reduce((s, b) => s + b.partySize, 0);

  const standbyRecoveredVerified = state.bookings
    .filter(
      (b) =>
        b.status === 'checked-in' &&
        (b.source === 'standby-direct' || b.source === 'voluntary-swap'),
    )
    .reduce((s, b) => s + (b.verifiedPresentCount ?? b.partySize), 0);

  const walkInDirectPlaces = state.slots.reduce((s, slot) => s + slot.walkInCount, 0);
  const totalSlotCapacity = state.slots.reduce((s, slot) => s + slot.capacity, 0);
  const waitingGroupsCount = state.standbyRequests.filter(
    (r) => r.status === 'waiting' || r.status === 'offered',
  ).length;
  const duplicateScansBlocked = state.checkIns.filter((c) => c.duplicate).length;

  return {
    totalBookedPlaces,
    totalSlotCapacity,
    verifiedVisits,
    standbyRecoveredBooked,
    standbyRecoveredVerified,
    walkInDirectPlaces,
    waitingGroupsCount,
    duplicateScansBlocked,
  };
}
