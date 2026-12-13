import type { CrewProfile, FestivalStateSnapshot, FestivalCommand } from '../domain/types.js';
import {
  getWalkMinutesBetweenCoords as walk,
  STAGE_ANCHORS,
  type LiveVenue,
  type FestivalZoneId,
} from '../../data/mockVenues.js';
import {
  computeFlowStopTiming,
  resolveCrewFlowWindow,
  verifySlotFeasibility,
} from '../solver/feasibility.js';
// Illustrative per-person spend, never presented as a merchant quote.
export const estimates: Record<string, number> = {
  'smash-burger-lab': 45,
  'taco-cartel': 35,
  'tokyo-street-ramen': 55,
  'music-video-booth-west': 0,
  'music-video-booth-east': 0,
  'toalete-nord-main': 0,
  'toalete-plaza-central': 0,
  'toalete-faleza-sud': 0,
  'nibiru-giant-wheel': 30,
  'vr-laser-arena': 40,
  'neon-cocktail-bar': 35,
  'sunset-oasis-lounge': 20,
  'nibiru-official-drop-store': 100,
  'custom-sneaker-bar': 80,
};
export interface Preferences {
  budget: number;
  likes: string[];
}
export interface Intent {
  categories?: string[];
  experience?: string;
  venue?: string;
  groupSize?: number;
  origin?: FestivalZoneId;
  buffer?: number;
  budget?: number;
  artist?: string;
  priority?: 'price' | 'walk' | 'time';
  availableFrom?: number;
  maxMinutes?: number;
}
export type Choice = {
  kind: 'route' | 'book' | 'wait';
  ids: string[];
  title: string;
  price: number;
  walk: number;
  queue: number;
  duration: number;
  sessionId?: string;
  start?: string;
  end?: string;
  cutoff?: string;
  group: string;
  reducedBuffer?: number;
  alternative?: boolean;
  skipStop?: boolean;
  partySize: number;
  commands: FestivalCommand[];
};
export function guide(
  snapshot: FestivalStateSnapshot,
  original: CrewProfile,
  prefs: Preferences,
  intent: Intent = {},
) {
  const crew = { ...original };
  const patch: Extract<FestivalCommand, { type: 'UPSERT_CREW' }> = {
    type: 'UPSERT_CREW',
    crewId: crew.id,
  };
  if (intent.groupSize && intent.groupSize !== crew.groupSize) patch.groupSize = intent.groupSize;
  if (intent.buffer && intent.buffer !== crew.bufferMinutes) patch.bufferMinutes = intent.buffer;
  if (intent.origin && (intent.origin !== crew.originAnchorId || crew.boundOriginSetId)) {
    patch.originAnchorId = intent.origin;
    patch.boundOriginSetId = null;
    patch.manualAvailableFromMin = null;
  }
  if (intent.availableFrom != null) patch.manualAvailableFromMin = intent.availableFrom;
  if (intent.artist && !crew.mustSeeSetIds.includes(intent.artist)) {
    patch.mustSeeSetIds = [...crew.mustSeeSetIds, intent.artist];
    patch.targetNextSetId = null;
  }
  const { type: _, crewId: __, ...profile } = patch;
  Object.assign(crew, profile);
  const { effectiveClockMin, effectiveLineup, venues } = snapshot;
  const window = resolveCrewFlowWindow({ crew, effectiveClockMin, effectiveLineup });
  const next = window.nextConcertSet,
    stage = next && STAGE_ANCHORS[next.stage].coords;
  const direct = stage ? walk(window.originCoords, stage) : 0;
  const pass = Object.values(snapshot.flowPasses).find(
    (p) => p.crewId === crew.id && p.status === 'ACTIVE',
  );
  const booked = Object.values(snapshot.bookings)
    .filter((b) => b.crewId === crew.id && b.status === 'CONFIRMED')
    .map((b) => snapshot.sessions[b.sessionId])
    .filter((s) => s && s.endMin > effectiveClockMin)
    .sort((a, b) => a.startMin - b.startMin);
  const limit = Math.min(
    window.usableBudgetMinutes ?? Infinity,
    intent.maxMinutes ?? Infinity,
    1620 - window.departMin,
  );
  const budget = intent.budget ?? prefs.budget;
  const cats = intent.categories ?? prefs.likes;
  const live = venues.filter((v) => v.isLive && estimates[v.id] !== undefined);
  const flows = live.filter((v) => v.serviceMode === 'PARALLEL_STATIONS');
  const wantsSlot = !!intent.experience || cats.includes('entertainment');
  const flowCats = cats.filter((c) => c !== 'entertainment');
  const combine = !!intent.categories && wantsSlot && flowCats.length > 0;
  const options: Choice[] = [];
  const explicit = !!intent.categories;
  const routes: LiveVenue[][] = explicit
    ? [[]]
    : flows.filter((v) => flowCats.includes(v.category)).map((v) => [v]);
  if (explicit)
    for (const cat of flowCats) {
      const choices = flows.filter(
        (v) =>
          v.category === cat &&
          (!intent.venue ||
            v.id === intent.venue ||
            venues.find((x) => x.id === intent.venue)?.category !== cat),
      );
      const nextRoutes = routes.flatMap((r) => choices.map((v) => [...r, v]));
      routes.splice(0, routes.length, ...nextRoutes);
    }
  function commands(buffer?: number): FestivalCommand[] {
    const changes = buffer ? { ...patch, bufferMinutes: buffer } : patch;
    return Object.keys(changes).length > 2 ? [changes] : [];
  }
  const routeCommand = (ids: string[]): FestivalCommand => ({
    type: 'CREATE_FLOW_PASS',
    crewId: crew.id,
    stopVenueIds: ids,
    originAnchorId: window.originAnchorId,
    nextStage: next?.stage ?? null,
    targetArrivalMin: window.targetStageArrivalMin,
    usableBudgetMinutes: window.usableBudgetMinutes,
  });
  const amount = (vs: LiveVenue[]) => vs.reduce((n, v) => n + estimates[v.id], 0);
  if (!combine)
    for (const stops of routes) {
      if (!stops.length || amount(stops) > budget) continue;
      let prev = window.originCoords,
        walking = 0,
        queue = 0,
        stay = 0;
      for (const v of stops) {
        walking += walk(prev, v.coords);
        prev = v.coords;
        const timing = computeFlowStopTiming(v, crew.groupSize);
        queue += timing.queueWaitMinutes;
        stay += timing.totalStayMinutes;
      }
      const appointment = booked[0],
        loc = appointment && live.find((v) => v.id === appointment.venueId);
      if (
        appointment &&
        (!loc ||
          window.departMin + walking + stay + walk(prev, loc.coords) > appointment.checkInCutoffMin)
      )
        continue;
      if (stage) walking += walk(prev, stage);
      const duration = walking + stay;
      if (duration > limit) continue;
      const ids = stops.map((v) => v.id);
      options.push({
        partySize: crew.groupSize,
        kind: 'route',
        group: ids.join('/'),
        title: stops.map((v) => v.name).join(' → '),
        ids,
        price: amount(stops),
        walk: walking,
        queue,
        duration,
        commands: [...commands(), routeCommand(ids)],
      });
    }
  if (wantsSlot) {
    const active = pass?.stops.filter((s) => s.status === 'EN_ROUTE').map((s) => s.venueId) ?? [];
    const slotRoutes = combine ? [...routes, []] : [[]];
    for (const session of Object.values(snapshot.sessions)
      .filter(
        (s) =>
          s.status === 'OPEN' &&
          s.checkInCutoffMin >= window.departMin &&
          s.startMin < window.departMin + limit,
      )
      .sort((a, b) => a.startMin - b.startMin)) {
      const v = live.find((x) => x.id === session.venueId);
      if (
        !v ||
        session.capacity < crew.groupSize ||
        booked.some((s) => s.equivalenceGroup === session.equivalenceGroup)
      )
        continue;
      const alternative = !!intent.experience && session.equivalenceGroup !== intent.experience;
      for (const stops of slotRoutes) {
        const price = amount([...stops, v]);
        if (price > budget) continue;
        const ids = stops.map((x) => x.id);
        const check = (c: CrewProfile) =>
          verifySlotFeasibility({
            ...snapshot,
            crew: c,
            session,
            overrideFlowVenueIds: ids.length ? ids : active,
            computeRelaxations: !alternative,
          });
        let result = check(crew);
        let reducedBuffer: number | undefined;
        if (!result.feasible && !result.eligibleForStandby) {
          const rel = result.relaxations.find((x) => x.kind === 'REDUCE_BUFFER');
          if (!rel || rel.kind !== 'REDUCE_BUFFER' || ids.length) continue;
          reducedBuffer = rel.suggestedBufferMin;
          result = check({ ...crew, bufferMinutes: reducedBuffer });
        }
        const wait = !result.feasible;
        if (
          wait &&
          (!result.eligibleForStandby ||
            alternative ||
            ids.length ||
            Object.values(snapshot.standbyRequests).some(
              (r) =>
                r.crewId === crew.id &&
                r.equivalenceGroup === session.equivalenceGroup &&
                ['WAITING', 'OFFER_PENDING'].includes(r.status),
            ))
        )
          continue;
        const duration =
          (result.arriveAtNextStageMin ?? result.postFlowStops.at(-1)?.departMin ?? session.endMin) -
          window.departMin;
        if (
          duration > limit + (reducedBuffer ? crew.bufferMinutes - reducedBuffer : 0) ||
          duration > (intent.maxMinutes ?? Infinity) ||
          duration < 0
        )
          continue;
        const actions = commands(reducedBuffer);
        if (wait)
          actions.push({
            type: 'CREATE_STANDBY',
            crewId: crew.id,
            equivalenceGroup: session.equivalenceGroup,
            acceptableVenueIds: live
              .filter((x) => x.equivalenceGroup === session.equivalenceGroup)
              .map((x) => x.id),
            earliestStartMin: window.departMin,
            latestEndMin: window.departMin + limit,
          });
        else {
          actions.push({ type: 'BOOK_SESSION', crewId: crew.id, sessionId: session.id });
          if (ids.length) actions.push(routeCommand(ids));
        }
        const parts = [
          ...result.preFlowStops.map((x) => x.venueName),
          v.name,
          ...result.postFlowStops.map((x) => x.venueName),
        ];
        options.push({
          partySize: crew.groupSize,
          kind: wait ? 'wait' : 'book',
          ids: [v.id, ...ids],
          title: parts.join(' → '),
          group: session.equivalenceGroup,
          sessionId: session.id,
          start: session.startHHMM,
          end: session.endHHMM,
          cutoff: session.cutoffHHMM,
          price,
          duration,
          walk: result.totalWalkMinutes,
          queue: [...result.preFlowStops, ...result.postFlowStops].reduce(
            (n, s) => n + s.queueWaitMinutes,
            0,
          ),
          commands: actions,
          reducedBuffer,
          alternative,
          skipStop: combine && !ids.length,
        });
      }
    }
  }
  const score = (c: Choice) =>
    Number(c.alternative) * 6 +
    Number(c.skipStop) * 8 +
    Number(c.kind === 'wait') * 2 +
    Number(!!c.reducedBuffer) * 4;
  const order = intent.priority === 'price' ? 'price' : intent.priority === 'walk' ? 'walk' : 'duration';
  options.sort((a, b) => score(a) - score(b) || a[order] - b[order] || a.duration - b.duration);
  const unique = options.filter(
    (o, i) =>
      options.findIndex((c) => c.group === o.group && !!c.reducedBuffer === !!o.reducedBuffer) === i,
  );
  const choices = unique.slice(0, 3);
  if (
    !explicit &&
    choices.length === 3 &&
    unique.some((c) => c.kind === 'book') &&
    choices.every((c) => c.kind === 'route')
  )
    choices[2] = unique.find((c) => c.kind === 'book')!;
  return { crew, window, next, direct, limit, budget, choices, pass, booked };
}
export const choiceKey = (choice: Choice) =>
  JSON.stringify([choice.partySize, choice.commands, choice.price, choice.duration, choice.queue]);
