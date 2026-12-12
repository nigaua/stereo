import { formatHHMM, getWalkMinutes } from '@/data/festivalMapGeo';
import type {
  EvaluatedOption,
  FanGroup,
  FestivalState,
  StageShow,
  VenueConfig,
  VenueSlot,
} from '@/types/festival';

export function getEffectiveGroupDeparture(state: FestivalState, group: FanGroup): number {
  let departure = Math.max(state.clockMinutes, group.freeFromMinutes);
  if (group.stayUntilShowId) {
    const currentShow = state.shows.find((s) => s.id === group.stayUntilShowId);
    if (currentShow) {
      departure = Math.max(departure, currentShow.endMinutes + currentShow.delayMinutes);
    }
  }
  return departure;
}

export function getEffectiveNextShowTarget(
  state: FestivalState,
  group: FanGroup,
): { show: StageShow; effectiveStart: number; targetArrival: number } | undefined {
  if (!group.nextShowId) return undefined;
  const show = state.shows.find((s) => s.id === group.nextShowId);
  if (!show) return undefined;
  const effectiveStart = show.startMinutes + show.delayMinutes;
  const targetArrival = effectiveStart - group.arrivalBufferMinutes;
  return { show, effectiveStart, targetArrival };
}

export function getSlotRemainingCapacity(state: FestivalState, slot: VenueSlot): number {
  const booked = state.bookings
    .filter((b) => b.slotId === slot.id && b.status !== 'cancelled')
    .reduce((sum, b) => sum + b.partySize, 0);
  return Math.max(0, slot.capacity - slot.walkInCount - booked);
}

export function evaluateSlotForGroup(
  state: FestivalState,
  group: FanGroup,
  venue: VenueConfig,
  slot: VenueSlot,
  options?: { ignoreBookingId?: string },
): EvaluatedOption {
  const departureMinutes = getEffectiveGroupDeparture(state, group);
  const walkToVenueMinutes = getWalkMinutes(group.currentZoneId, venue.zoneId, state.zones);
  const arrivalAtVenueMinutes = departureMinutes + walkToVenueMinutes;
  const cutoffMinutes = slot.startMinutes - venue.cutoffMinutesBefore;

  const bookedSeats = state.bookings
    .filter(
      (b) =>
        b.slotId === slot.id &&
        b.status !== 'cancelled' &&
        b.id !== options?.ignoreBookingId,
    )
    .reduce((sum, b) => sum + b.partySize, 0);
  const remainingCapacity = Math.max(0, slot.capacity - slot.walkInCount - bookedSeats);

  const nextTarget = getEffectiveNextShowTarget(state, group);
  const walkToNextStageMinutes = nextTarget
    ? getWalkMinutes(venue.zoneId, nextTarget.show.stageZoneId, state.zones)
    : 0;
  const arrivalAtNextStageMinutes = nextTarget
    ? slot.endMinutes + walkToNextStageMinutes
    : undefined;
  const marginMinutes =
    nextTarget && arrivalAtNextStageMinutes !== undefined
      ? nextTarget.targetArrival - arrivalAtNextStageMinutes
      : undefined;

  const reasons: string[] = [];
  let timingCompatible = true;

  if (!venue.isOpen) {
    timingCompatible = false;
    reasons.push(`${venue.name} este momentan închis.`);
  }

  const maxAllowed = Math.min(venue.maxGroupSize, slot.capacity);
  if (group.size > maxAllowed) {
    timingCompatible = false;
    reasons.push(
      `Grupul are ${group.size} persoane, peste limita de ${maxAllowed} locuri/sesiune (grupul nu este despărțit).`,
    );
  }

  if (state.clockMinutes > cutoffMinutes) {
    timingCompatible = false;
    reasons.push(
      `Check-in-ul s-a închis la ${formatHHMM(cutoffMinutes)} (acum este ${formatHHMM(state.clockMinutes)}).`,
    );
  } else if (arrivalAtVenueMinutes > cutoffMinutes) {
    timingCompatible = false;
    reasons.push(
      `Ajungeți la ${formatHHMM(arrivalAtVenueMinutes)} (plecare ${formatHHMM(departureMinutes)} + ${walkToVenueMinutes} min mers), după cutoff-ul de la ${formatHHMM(cutoffMinutes)}.`,
    );
  }

  if (nextTarget && arrivalAtNextStageMinutes !== undefined && marginMinutes !== undefined) {
    if (marginMinutes < 0) {
      timingCompatible = false;
      reasons.push(
        `Sesiunea se termină la ${formatHHMM(slot.endMinutes)} + ${walkToNextStageMinutes} min mers = sosire ${formatHHMM(arrivalAtNextStageMinutes)}, cu ${Math.abs(marginMinutes)} min după ținta ${formatHHMM(nextTarget.targetArrival)}.`,
      );
    }
  }

  let availability: EvaluatedOption['availability'];
  if (!timingCompatible) {
    availability = 'incompatible';
  } else if (remainingCapacity >= group.size) {
    availability = 'bookable-now';
  } else {
    availability = 'timing-fits-but-full';
    reasons.push(
      `Orarul se potrivește, dar mai sunt ${remainingCapacity} din ${slot.capacity} locuri (aveți nevoie de ${group.size}).`,
    );
  }

  const summaryLine =
    availability === 'bookable-now'
      ? `Sosire ${formatHHMM(arrivalAtVenueMinutes)} (cutoff ${formatHHMM(cutoffMinutes)})${
          arrivalAtNextStageMinutes !== undefined && marginMinutes !== undefined
            ? ` · la scenă la ${formatHHMM(arrivalAtNextStageMinutes)} (+${marginMinutes} min rezervă)`
            : ''
        }`
      : reasons[0] ?? 'Indisponibil';

  const score =
    (availability === 'bookable-now' ? 1000 : availability === 'timing-fits-but-full' ? 500 : 0) +
    (marginMinutes ?? 15) -
    walkToVenueMinutes * 2 -
    Math.max(0, slot.startMinutes - arrivalAtVenueMinutes);

  return {
    id: `${venue.id}::${slot.id}`,
    venueId: venue.id,
    venueName: `${venue.name} · ${formatHHMM(slot.startMinutes)}–${formatHHMM(slot.endMinutes)}`,
    category: venue.category,
    mode: 'slot',
    slotId: slot.id,
    availability,
    departureMinutes,
    walkToVenueMinutes,
    arrivalAtVenueMinutes,
    queueWaitMinutes: 0,
    activityStartMinutes: slot.startMinutes,
    activityEndMinutes: slot.endMinutes,
    cutoffMinutes,
    walkToNextStageMinutes,
    arrivalAtNextStageMinutes,
    targetNextStageMinutes: nextTarget?.targetArrival,
    marginMinutes,
    remainingCapacity,
    totalCapacity: slot.capacity,
    reasons,
    summaryLine,
    score,
  };
}

export function evaluateQueueVenueForGroup(
  state: FestivalState,
  group: FanGroup,
  venue: VenueConfig,
): EvaluatedOption {
  const departureMinutes = getEffectiveGroupDeparture(state, group);
  const walkToVenueMinutes = getWalkMinutes(group.currentZoneId, venue.zoneId, state.zones);
  const arrivalAtVenueMinutes = departureMinutes + walkToVenueMinutes;
  const activityStartMinutes = arrivalAtVenueMinutes + venue.queueWaitMinutes;
  const activityEndMinutes = activityStartMinutes + venue.durationMinutes;

  const nextTarget = getEffectiveNextShowTarget(state, group);
  const walkToNextStageMinutes = nextTarget
    ? getWalkMinutes(venue.zoneId, nextTarget.show.stageZoneId, state.zones)
    : 0;
  const arrivalAtNextStageMinutes = nextTarget
    ? activityEndMinutes + walkToNextStageMinutes
    : undefined;
  const marginMinutes =
    nextTarget && arrivalAtNextStageMinutes !== undefined
      ? nextTarget.targetArrival - arrivalAtNextStageMinutes
      : undefined;

  const reasons: string[] = [];
  let timingCompatible = true;

  if (!venue.isOpen) {
    timingCompatible = false;
    reasons.push(`${venue.name} este momentan închis.`);
  }

  if (group.size > venue.maxGroupSize) {
    timingCompatible = false;
    reasons.push(
      `Grupul are ${group.size} persoane, peste capacitatea de ${venue.maxGroupSize} locuri/masă.`,
    );
  }

  if (nextTarget && arrivalAtNextStageMinutes !== undefined && marginMinutes !== undefined) {
    if (marginMinutes < 0) {
      timingCompatible = false;
      reasons.push(
        `Mers (${walkToVenueMinutes}m) + coadă (${venue.queueWaitMinutes}m) + vizită (${venue.durationMinutes}m) + drum scenă (${walkToNextStageMinutes}m) = sosire ${formatHHMM(arrivalAtNextStageMinutes)} (țintă ${formatHHMM(nextTarget.targetArrival)}).`,
      );
    }
  }

  let availability: EvaluatedOption['availability'];
  if (!timingCompatible) {
    availability = 'incompatible';
  } else if (venue.openSeats >= group.size) {
    availability = 'bookable-now';
  } else {
    availability = 'timing-fits-but-full';
    reasons.push(
      `Vă încadrați ca timp, dar sunt doar ${venue.openSeats} locuri libere acum (necesar ${group.size}).`,
    );
  }

  const summaryLine =
    availability === 'bookable-now'
      ? `Sosire ${formatHHMM(arrivalAtVenueMinutes)} · coadă ${venue.queueWaitMinutes}m · gata la ${formatHHMM(activityEndMinutes)}${
          arrivalAtNextStageMinutes !== undefined && marginMinutes !== undefined
            ? ` · la scenă ${formatHHMM(arrivalAtNextStageMinutes)} (+${marginMinutes}m)`
            : ''
        }`
      : reasons[0] ?? 'Indisponibil';

  const score =
    (availability === 'bookable-now' ? 950 : availability === 'timing-fits-but-full' ? 480 : 0) +
    (marginMinutes ?? 15) -
    venue.queueWaitMinutes * 2 -
    walkToVenueMinutes * 2;

  return {
    id: `${venue.id}::live`,
    venueId: venue.id,
    venueName: venue.name,
    category: venue.category,
    mode: 'queue',
    availability,
    departureMinutes,
    walkToVenueMinutes,
    arrivalAtVenueMinutes,
    queueWaitMinutes: venue.queueWaitMinutes,
    activityStartMinutes,
    activityEndMinutes,
    cutoffMinutes: activityStartMinutes,
    walkToNextStageMinutes,
    arrivalAtNextStageMinutes,
    targetNextStageMinutes: nextTarget?.targetArrival,
    marginMinutes,
    remainingCapacity: venue.openSeats,
    totalCapacity: venue.totalSeats,
    reasons,
    summaryLine,
    score,
  };
}

export function evaluateAllOptionsForGroup(
  state: FestivalState,
  group: FanGroup,
): EvaluatedOption[] {
  const results: EvaluatedOption[] = [];

  for (const venue of state.venues) {
    if (
      group.preferredCategory !== 'all' &&
      venue.category !== group.preferredCategory
    ) {
      continue;
    }

    if (venue.mode === 'slot') {
      const venueSlots = state.slots
        .filter((s) => s.venueId === venue.id)
        .sort((a, b) => a.startMinutes - b.startMinutes);
      for (const slot of venueSlots) {
        results.push(evaluateSlotForGroup(state, group, venue, slot));
      }
    } else {
      results.push(evaluateQueueVenueForGroup(state, group, venue));
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

/** Explain why a waiting standby group cannot directly take currently open slots */
export function explainStandbyBlockers(state: FestivalState, groupId: string): string {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return 'Grup necunoscut.';

  const openSlotNotes: string[] = [];
  for (const slot of state.slots) {
    const rem = getSlotRemainingCapacity(state, slot);
    if (rem >= group.size) {
      const venue = state.venues.find((v) => v.id === slot.venueId);
      if (!venue) continue;
      const ev = evaluateSlotForGroup(state, group, venue, slot);
      if (ev.availability !== 'bookable-now' && ev.reasons[0]) {
        openSlotNotes.push(`${venue.name} ${formatHHMM(slot.startMinutes)}: ${ev.reasons[0]}`);
      }
    }
  }

  if (openSlotNotes.length > 0) {
    return openSlotNotes.join(' | ');
  }
  return 'Toate sesiunile compatibile cu orarul grupului sunt ocupate 100%.';
}
