import {
  formatFestivalMinutes,
  getWalkMinutesBetweenCoords,
  getZoneAnchor,
  parseFestivalHHMMToMinutes,
  STAGE_ANCHORS,
  type FestivalZoneId,
  type LiveVenue,
  type MapCoordinate,
  type VenueCategory,
} from '../../data/mockVenues.js';
import type {
  CrewFlexibility,
  CrewProfile,
  EffectiveArtistSet,
  FestivalStateSnapshot,
  SessionSlot,
} from '../domain/types.js';
import type { FestivalRepository } from '../repository/festivalRepository.js';
import {
  computeFlowStopTiming,
  resolveCrewFlowWindow,
  verifySlotFeasibility,
} from '../solver/feasibility.js';

export interface AgentUiDirectives {
  activeTab?: 'select' | 'schedule' | 'map';
  focusVenueIds?: string[];
  highlightSessionId?: string | null;
  openPassesDrawer?: boolean;
}

export interface ExecutedToolRecord {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
}

export function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9:\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchAnchorZone(query: string): FestivalZoneId | null {
  const q = normalizeText(query);
  if (!q) return null;
  if (q.includes('side')) return 'Side Stage';
  if (q.includes('main')) return 'Main Stage';
  if (q.includes('pulse')) return 'Pulse Stage';
  if (q.includes('plaza') || q.includes('centru') || q.includes('central')) {
    return 'PLAZA_CENTRAL';
  }
  if (
    q.includes('intrare') ||
    q.includes('entry') ||
    q.includes('poarta') ||
    q.includes('qr') ||
    q.includes('gate')
  ) {
    return 'ENTRY_QR';
  }
  return null;
}

const ARTIST_STOP_WORDS = new Set([
  'stage',
  'main',
  'side',
  'pulse',
  'live',
  'the',
  'and',
  'crew',
  'b2b',
  'set',
  'sets',
  'concert',
  'concerte',
  'random',
  'scena',
  'scene',
  'ora',
  'ro',
  'show',
  'band',
  'synth',
  'house',
  'trap',
  'techno',
  'urban',
]);

export function isMeaningfulArtistToken(tok: string): boolean {
  if (!tok || ARTIST_STOP_WORDS.has(tok)) return false;
  return tok.length >= 4 || tok === '808' || tok === 'vex';
}

export function matchArtistSet(
  query: string,
  lineup: readonly EffectiveArtistSet[],
): EffectiveArtistSet | null {
  const q = normalizeText(query);
  if (!q || ARTIST_STOP_WORDS.has(q)) return null;

  const qTokens = q.split(' ').filter(Boolean);
  const meaningfulQueryTokens = qTokens.filter(isMeaningfulArtistToken);

  // 1. Direct ID or full artist name match
  for (const set of lineup) {
    const normName = normalizeText(set.artistName);
    const normId = normalizeText(set.id);
    if (q === normId || q === normName) {
      return set;
    }
    if (normName.length >= 4 && q.includes(normName)) {
      return set;
    }
  }

  // 2. Multi-token phrase or token-level match (never matching generic stop-words or inner-word noise)
  if (meaningfulQueryTokens.length > 0) {
    for (const set of lineup) {
      const normName = normalizeText(set.artistName);
      if (q.includes(' ') && q.length >= 5 && normName.includes(q)) {
        return set;
      }
    }

    let bestSet: EffectiveArtistSet | null = null;
    let bestScore = 0;
    for (const set of lineup) {
      const normName = normalizeText(set.artistName);
      const nameTokens = normName.split(' ').filter(Boolean);
      let score = 0;
      for (const tok of meaningfulQueryTokens) {
        if (nameTokens.some((nt) => nt === tok)) {
          score += 2;
        } else if (
          tok.length >= 4 &&
          nameTokens.some((nt) => nt.startsWith(tok))
        ) {
          score += 1;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestSet = set;
      }
    }
    if (bestSet) return bestSet;
  }

  // 3. Stage + time match (e.g. "Side Stage 19:30" or "Main Stage 20:30")
  const stageMatch = matchAnchorZone(q);
  const timeMatch = /(\d{1,2}:\d{2})/.exec(q);
  if (
    stageMatch &&
    (stageMatch === 'Main Stage' ||
      stageMatch === 'Side Stage' ||
      stageMatch === 'Pulse Stage') &&
    timeMatch
  ) {
    const mins = parseFestivalHHMMToMinutes(timeMatch[1]);
    if (mins !== null) {
      const stageSets = lineup.filter((s) => s.stage === stageMatch);
      const exactOrContaining = stageSets.find(
        (s) =>
          Math.abs(s.endMinutes - mins) <= 15 ||
          Math.abs(s.startMinutes - mins) <= 15 ||
          (s.startMinutes <= mins && mins <= s.endMinutes),
      );
      if (exactOrContaining) return exactOrContaining;
    }
  }

  return null;
}

export type SetTemporalStatus = 'ENDED' | 'LIVE_NOW' | 'UPCOMING';

export function getSetTemporalStatus(
  set: Pick<EffectiveArtistSet, 'startMinutes' | 'endMinutes'>,
  effectiveClockMin: number,
): SetTemporalStatus {
  if (set.endMinutes <= effectiveClockMin) return 'ENDED';
  if (set.startMinutes <= effectiveClockMin) return 'LIVE_NOW';
  return 'UPCOMING';
}

export interface ComputedFreeWindowDigest {
  windowIndex: number;
  label: string;
  fromZone: FestivalZoneId;
  fromLabel: string;
  fromMin: number;
  fromHHMM: string;
  toSetId: string;
  toArtist: string;
  toStage: EffectiveArtistSet['stage'];
  toConcertStartMin: number;
  toConcertStartHHMM: string;
  targetStageArrivalMin: number;
  targetStageArrivalHHMM: string;
  rawGapMinutes: number;
  bufferMinutes: number;
  directStageWalkMinutes: number;
  usableBudgetMinutes: number;
  detourMinutesAfterDirectWalk: number;
  canFitQuickStop: boolean;
}

export interface CrewScheduleDigest {
  selectedConcerts: Array<{
    id: string;
    artistName: string;
    stage: EffectiveArtistSet['stage'];
    genre: string;
    isHeadliner: boolean;
    startHHMM: string;
    endHHMM: string;
    startMinutes: number;
    endMinutes: number;
    appliedDelayMinutes: number;
    overrideNoteRo: string | null;
    temporalStatus: SetTemporalStatus;
  }>;
  overlapWarnings: string[];
  pastOrStartedWarnings: string[];
  freeWindows: ComputedFreeWindowDigest[];
}

export function computeCrewScheduleDigest(
  state: FestivalStateSnapshot,
  crew: CrewProfile,
): CrewScheduleDigest {
  const selectedRaw = crew.mustSeeSetIds
    .map((id) => state.effectiveLineup.find((s) => s.id === id))
    .filter((s): s is EffectiveArtistSet => Boolean(s))
    .sort(
      (a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes,
    );

  const selectedConcerts = selectedRaw.map((s) => ({
    id: s.id,
    artistName: s.artistName,
    stage: s.stage,
    genre: s.genre,
    isHeadliner: Boolean(s.isHeadliner),
    startHHMM: s.startHHMM,
    endHHMM: s.endHHMM,
    startMinutes: s.startMinutes,
    endMinutes: s.endMinutes,
    appliedDelayMinutes: s.appliedDelayMinutes,
    overrideNoteRo: s.overrideNoteRo,
    temporalStatus: getSetTemporalStatus(s, state.effectiveClockMin),
  }));

  const pastOrStartedWarnings: string[] = [];
  for (const s of selectedConcerts) {
    if (s.temporalStatus === 'ENDED') {
      pastOrStartedWarnings.push(
        `${s.artistName} (${s.startHHMM}–${s.endHHMM} @ ${s.stage}) s-a încheiat deja (ora actuală: ${state.effectiveClockHHMM}).`,
      );
    } else if (
      s.temporalStatus === 'LIVE_NOW' &&
      s.id !== crew.boundOriginSetId
    ) {
      pastOrStartedWarnings.push(
        `${s.artistName} (${s.startHHMM}–${s.endHHMM} @ ${s.stage}) a început deja și este LIVE acum (până la ${s.endHHMM}).`,
      );
    }
  }

  const overlapWarnings: string[] = [];
  const activeOrUpcomingSelected = selectedRaw.filter(
    (s) => s.endMinutes > state.effectiveClockMin,
  );
  for (let i = 0; i < activeOrUpcomingSelected.length; i++) {
    for (let j = i + 1; j < activeOrUpcomingSelected.length; j++) {
      const a = activeOrUpcomingSelected[i]!;
      const b = activeOrUpcomingSelected[j]!;
      const stageWalk =
        a.stage === b.stage
          ? 0
          : getWalkMinutesBetweenCoords(
              STAGE_ANCHORS[a.stage].coords,
              STAGE_ANCHORS[b.stage].coords,
            );
      if (a.endMinutes > b.startMinutes) {
        const overlapMin =
          Math.min(a.endMinutes, b.endMinutes) - b.startMinutes;
        overlapWarnings.push(
          `Suprapunere ${overlapMin} min: ${a.artistName} (${a.startHHMM}–${a.endHHMM} @ ${a.stage}) se suprapune cu ${b.artistName} (${b.startHHMM}–${b.endHHMM} @ ${b.stage}).`,
        );
      } else if (a.endMinutes + stageWalk > b.startMinutes) {
        overlapWarnings.push(
          `Tranziție strânsă: între finalul ${a.artistName} (${a.endHHMM} @ ${a.stage}) și începutul ${b.artistName} (${b.startHHMM} @ ${b.stage}) sunt doar ${b.startMinutes - a.endMinutes} min, iar drumul între scene durează ${stageWalk} min.`,
        );
      }
    }
  }

  const freeWindows: ComputedFreeWindowDigest[] = [];
  const currentWin = resolveCrewFlowWindow({
    crew,
    effectiveClockMin: state.effectiveClockMin,
    effectiveLineup: state.effectiveLineup,
  });

  if (currentWin.nextConcertSet) {
    const toSet = currentWin.nextConcertSet;
    const directWalk = getWalkMinutesBetweenCoords(
      currentWin.originCoords,
      STAGE_ANCHORS[toSet.stage].coords,
    );
    const targetArr =
      currentWin.targetStageArrivalMin ??
      toSet.startMinutes - crew.bufferMinutes;
    const usable =
      currentWin.usableBudgetMinutes ?? targetArr - currentWin.departMin;
    const detour = usable - directWalk;
    freeWindows.push({
      windowIndex: 1,
      label: `Plecare ${currentWin.originLabel} (${formatFestivalMinutes(currentWin.departMin)}) → ${toSet.artistName} (${toSet.startHHMM} @ ${toSet.stage})`,
      fromZone: currentWin.originAnchorId,
      fromLabel: currentWin.originLabel,
      fromMin: currentWin.departMin,
      fromHHMM: formatFestivalMinutes(currentWin.departMin),
      toSetId: toSet.id,
      toArtist: toSet.artistName,
      toStage: toSet.stage,
      toConcertStartMin: toSet.startMinutes,
      toConcertStartHHMM: toSet.startHHMM,
      targetStageArrivalMin: targetArr,
      targetStageArrivalHHMM: formatFestivalMinutes(targetArr),
      rawGapMinutes: toSet.startMinutes - currentWin.departMin,
      bufferMinutes: crew.bufferMinutes,
      directStageWalkMinutes: directWalk,
      usableBudgetMinutes: usable,
      detourMinutesAfterDirectWalk: detour,
      canFitQuickStop: detour >= 6,
    });
  }

  const upcomingChain = selectedRaw.filter(
    (s) =>
      s.id !== crew.boundOriginSetId &&
      s.startMinutes >= currentWin.departMin &&
      s.startMinutes > state.effectiveClockMin,
  );
  for (let k = 0; k < upcomingChain.length - 1; k++) {
    const prevSet = upcomingChain[k]!;
    const nextSet = upcomingChain[k + 1]!;
    const fromMin = prevSet.endMinutes;
    const directWalk =
      prevSet.stage === nextSet.stage
        ? 0
        : getWalkMinutesBetweenCoords(
            STAGE_ANCHORS[prevSet.stage].coords,
            STAGE_ANCHORS[nextSet.stage].coords,
          );
    const targetArr = nextSet.startMinutes - crew.bufferMinutes;
    const usable = targetArr - fromMin;
    const detour = usable - directWalk;
    freeWindows.push({
      windowIndex: freeWindows.length + 1,
      label: `După ${prevSet.artistName} (${prevSet.endHHMM} @ ${prevSet.stage}) → ${nextSet.artistName} (${nextSet.startHHMM} @ ${nextSet.stage})`,
      fromZone: prevSet.stage,
      fromLabel: prevSet.stage,
      fromMin,
      fromHHMM: formatFestivalMinutes(fromMin),
      toSetId: nextSet.id,
      toArtist: nextSet.artistName,
      toStage: nextSet.stage,
      toConcertStartMin: nextSet.startMinutes,
      toConcertStartHHMM: nextSet.startHHMM,
      targetStageArrivalMin: targetArr,
      targetStageArrivalHHMM: formatFestivalMinutes(targetArr),
      rawGapMinutes: nextSet.startMinutes - fromMin,
      bufferMinutes: crew.bufferMinutes,
      directStageWalkMinutes: directWalk,
      usableBudgetMinutes: usable,
      detourMinutesAfterDirectWalk: detour,
      canFitQuickStop: detour >= 6,
    });
  }

  return {
    selectedConcerts,
    overlapWarnings,
    pastOrStartedWarnings,
    freeWindows,
  };
}

export function matchEquivalenceGroup(query: string): string | null {
  const q = normalizeText(query);
  if (!q) return null;
  if (
    q.includes('video') ||
    q.includes('booth') ||
    q.includes('clip') ||
    q.includes('filma') ||
    q.includes('cabina')
  ) {
    return 'video-booth';
  }
  if (/\bvr\b/.test(q) || q.includes('laser') || q.includes('arena')) {
    return 'vr-arena';
  }
  if (
    q.includes('wheel') ||
    q.includes('roata') ||
    q.includes('panoramic') ||
    q.includes('giant')
  ) {
    return 'giant-wheel';
  }
  if (
    q.includes('sneaker') ||
    q.includes('custom') ||
    q.includes('adidasi') ||
    q.includes('aerograf') ||
    q.includes('pantofi')
  ) {
    return 'sneaker-custom';
  }
  return null;
}

export function matchFlowVenuesOrCategory(
  query: string,
  venues: readonly LiveVenue[],
): { matchedVenues: LiveVenue[]; category: VenueCategory | null } {
  const q = normalizeText(query);
  const flowVenues = venues.filter(
    (v) => v.isLive && v.serviceMode === 'PARALLEL_STATIONS',
  );

  // Specific venue name matches first
  const direct = flowVenues.filter((v) => {
    const nv = normalizeText(v.name);
    if (nv.includes(q) || q.includes(nv)) return true;
    if (q.includes('burger') && v.id === 'smash-burger-lab') return true;
    if (q.includes('taco') && v.id === 'taco-cartel') return true;
    if (q.includes('ramen') && v.id === 'tokyo-street-ramen') return true;
    if ((q.includes('cocktail') || q.includes('neon')) && v.id === 'neon-cocktail-bar') {
      return true;
    }
    if ((q.includes('oasis') || q.includes('lounge') || q.includes('chill')) && v.id === 'sunset-oasis-lounge') {
      return true;
    }
    if ((q.includes('drop') || q.includes('tricou') || q.includes('hanorac')) && v.id === 'nibiru-official-drop-store') {
      return true;
    }
    return false;
  });

  if (direct.length > 0) {
    return { matchedVenues: direct, category: direct[0].category };
  }

  let category: VenueCategory | null = null;
  if (
    /\b(food|eat\w*|hungry|meal|manca\w*|manan\w*|foame|masa|pranz|cina)\b/.test(
      q,
    )
  ) {
    category = 'food';
  } else if (
    q.includes('wc') ||
    q.includes('toalet') ||
    q.includes('toilet') ||
    q.includes('baie') ||
    q.includes('restroom') ||
    q.includes('bathroom')
  ) {
    category = 'toilet';
  } else if (
    q.includes('bar') ||
    q.includes('drink') ||
    q.includes('bautur') ||
    q.includes('bere') ||
    q.includes('apa') ||
    q.includes('water')
  ) {
    category = 'drinks';
  } else if (q.includes('merch') || q.includes('magazin') || q.includes('shop')) {
    category = 'merch';
  }

  if (category) {
    return {
      matchedVenues: flowVenues.filter((v) => v.category === category),
      category,
    };
  }

  return { matchedVenues: [], category: null };
}

export const AGENT_TOOL_DECLARATIONS = [
  {
    type: 'function' as const,
    name: 'get_festival_context',
    description:
      'Reads current live festival time, effective concert lineup (including stage delays), the crew profile, active bookings, pending swap offers, and live venue queues.',
    parameters: {
      type: 'object',
      properties: {
        categoryFilter: {
          type: 'string',
          description:
            'Optional category filter: all, food, entertainment, toilet, drinks, or merch.',
        },
        includeTimetableForVenueId: {
          type: 'string',
          description:
            'Optional venue ID to list upcoming discrete session slots.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'update_crew_plan',
    description:
      'Updates the fan crew profile: group size (1-8), current stage/zone, artist set they are staying at before departing, must-see concerts to protect, pre-concert arrival buffer minutes (5-30), swap flexibility, or optional food/WC/bar stops.',
    parameters: {
      type: 'object',
      properties: {
        crewName: {
          type: 'string',
          description: 'Optional friendly crew name.',
        },
        groupSize: {
          type: 'number',
          description: 'Number of friends staying together (1 to 20).',
        },
        originZoneQuery: {
          type: 'string',
          description:
            'Current location or stage (e.g. Side Stage, Main Stage, Pulse Stage, Plaza Central, Intrarea QR).',
        },
        stayUntilArtistOrTimeQuery: {
          type: 'string',
          description:
            'Artist name or HH:MM time until which the crew stays at their current stage before leaving (e.g. "NOVA K" or "19:30").',
        },
        clearStayUntil: {
          type: 'boolean',
          description:
            'If true, clears any previously saved stay-until artist/time constraint so the crew departs right away.',
        },
        mustSeeArtistQueries: {
          type: 'array',
          items: { type: 'string' },
          description:
            'List of must-see artist names or stage+time queries to add/protect (e.g. ["NOVA K", "TRAVIS WAVE"]). Existing saved concerts are preserved unless replaceMustSeeArtists is true.',
        },
        removeMustSeeArtistQueries: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional list of artist names or IDs to remove from the crew must-see concerts without clearing the rest.',
        },
        replaceMustSeeArtists: {
          type: 'boolean',
          description:
            'If true, replaces/clears previously saved must-see concerts instead of adding to them. Default false.',
        },
        bufferMinutes: {
          type: 'number',
          description:
            'Minutes the crew wants to arrive before their next concert starts (5 to 30).',
        },
        flexibility: {
          type: 'string',
          description:
            'EARLIER_PREFERRED, ANY_SAFE_SLOT, or STRICT.',
        },
        chainedFlowQueries: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional continuous-flow stops (food, toilet, drinks, merch) to chain around the plan.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'evaluate_itinerary_and_slots',
    description:
      'Runs the exact spatio-temporal solver to evaluate open and standby-eligible time slots for reservable experiences (Video Booth West/East, VR Laser Arena, Giant Wheel, Custom Sneaker Bar) and/or fastest continuous-flow queue venues.',
    parameters: {
      type: 'object',
      properties: {
        experienceQuery: {
          type: 'string',
          description:
            'Reservable experience or equivalence group (e.g. "video-booth", "vr-arena", "giant-wheel", "sneaker-custom").',
        },
        flowStopQueries: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional queue stops or categories (e.g. ["food", "toilet"]).',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'book_session_or_join_standby',
    description:
      'Atomically books the best feasible open session slot for the crew, or enrolls the whole group in dynamic Standby across equivalent booths when all feasible slots are currently full.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description:
            'Optional specific sessionId to book if already selected from evaluate_itinerary_and_slots.',
        },
        experienceQuery: {
          type: 'string',
          description:
            'Experience or equivalenceGroup (e.g. "video-booth", "vr-arena", "giant-wheel", "sneaker-custom") when letting the solver pick the best feasible slot or standby.',
        },
        joinStandbyIfFull: {
          type: 'boolean',
          description:
            'If true (recommended default), automatically joins Standby across equivalent venues when feasible slots are full.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'create_queue_route',
    description:
      'Creates a live virtual queue Fast-Pass across 1 to 3 continuous-flow stops (food, drinks, toilet, merch), picking the fastest live venue for each category and highlighting the route on the 3D map.',
    parameters: {
      type: 'object',
      properties: {
        stopQueries: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Venue IDs, names, or categories (e.g. ["food", "toilet"] or ["taco-cartel"]).',
        },
        windowIndex: {
          type: 'number',
          description:
            'Optional 1-based freeWindow index from update_crew_plan/CONTEXT LIVE NIBIRU when targeting an inter-concert break (e.g. 2 for the break after the first upcoming concert if there is no time before it).',
        },
      },
      required: ['stopQueries'],
    },
  },
  {
    type: 'function' as const,
    name: 'respond_to_swap_offer',
    description:
      'Accepts or declines a pending slot/swap notification offer for this crew.',
    parameters: {
      type: 'object',
      properties: {
        escrowId: {
          type: 'string',
          description:
            'Optional escrowId; if omitted, targets the crew active pending offer.',
        },
        decision: {
          type: 'string',
          description: 'ACCEPT or DECLINE.',
        },
      },
      required: ['decision'],
    },
  },
  {
    type: 'function' as const,
    name: 'manage_active_passes',
    description:
      'Cancels an active session booking, cancels a standby request, cancels an active virtual queue route, cancels all active passes, or reroutes an active queue stop to a faster live venue.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description:
            'CANCEL_BOOKING, CANCEL_STANDBY, CANCEL_QUEUE_ROUTE, REROUTE_QUEUE_STOP, or CANCEL_ALL_PASSES.',
        },
        targetId: {
          type: 'string',
          description:
            'Optional bookingId, standbyRequestId, flowPassId, or passCode.',
        },
        venueOrExperienceQuery: {
          type: 'string',
          description:
            'Optional venue name/ID or equivalenceGroup to target (or the old stop to replace when action is REROUTE_QUEUE_STOP).',
        },
        newVenueQuery: {
          type: 'string',
          description:
            'Optional replacement venue name/ID or category when action is REROUTE_QUEUE_STOP. If omitted, picks the fastest live alternative in the same category.',
        },
      },
      required: ['action'],
    },
  },
  {
    type: 'function' as const,
    name: 'focus_map_route',
    description:
      'Navigates the client UI to the 3D map or schedule tab and highlights specific venues on the 3D map. Only call when the user explicitly asks to switch views or highlight venues without booking (book_session_or_join_standby and create_queue_route already focus the 3D map automatically).',
    parameters: {
      type: 'object',
      properties: {
        activeTab: {
          type: 'string',
          description: 'map, schedule, or select.',
        },
        venueIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Venue IDs to focus on the 3D map.',
        },
        highlightSessionId: {
          type: 'string',
          description: 'Optional session ID to highlight.',
        },
      },
    },
  },
];

export async function ensureCrewExists(
  repository: FestivalRepository,
  crewId: string,
  nowMs: number,
): Promise<FestivalStateSnapshot> {
  const snap = await repository.getSnapshot(nowMs);
  if (snap.crews[crewId]) return snap;
  const created = await repository.executeCommand(
    {
      type: 'UPSERT_CREW',
      crewId,
      groupSize: 2,
      bufferMinutes: 15,
      claimHuman: true,
    },
    nowMs,
  );
  return created.snapshot;
}

export async function executeAgentTool(params: {
  repository: FestivalRepository;
  crewId: string;
  toolName: string;
  args: Record<string, unknown>;
  uiDirectives: AgentUiDirectives;
  nowMs: number;
}): Promise<{
  ok: boolean;
  summary: string;
  payload: Record<string, unknown>;
  snapshot: FestivalStateSnapshot;
}> {
  const { repository, crewId, toolName, args, uiDirectives, nowMs } = params;
  let state = await ensureCrewExists(repository, crewId, nowMs);
  const crew = state.crews[crewId]!;

  switch (toolName) {
    case 'get_festival_context': {
      const catFilter =
        typeof args.categoryFilter === 'string' ? args.categoryFilter : 'all';
      const venueTimetableId =
        typeof args.includeTimetableForVenueId === 'string'
          ? args.includeTimetableForVenueId
          : null;

      const myBookings = Object.values(state.bookings).filter(
        (b) =>
          b.crewId === crewId &&
          (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN'),
      );
      const myFlowPasses = Object.values(state.flowPasses).filter(
        (fp) => fp.crewId === crewId && fp.status === 'ACTIVE',
      );
      const myStandby = Object.values(state.standbyRequests).filter(
        (r) =>
          r.crewId === crewId &&
          (r.status === 'WAITING' || r.status === 'OFFER_PENDING'),
      );
      const myPendingOffers = Object.values(state.swapEscrows).filter(
        (e) =>
          e.status === 'PENDING' && e.hops.some((h) => h.crewId === crewId),
      );

      const flowWindow = resolveCrewFlowWindow({
        crew,
        effectiveClockMin: state.effectiveClockMin,
        effectiveLineup: state.effectiveLineup,
      });
      const scheduleDigest = computeCrewScheduleDigest(state, crew);

      const filteredVenues = state.venues
        .filter((v) => catFilter === 'all' || v.category === catFilter)
        .map((v) => {
          const walkFromOrigin = getWalkMinutesBetweenCoords(
            flowWindow.originCoords,
            v.coords,
          );
          const flowTiming =
            v.serviceMode === 'PARALLEL_STATIONS'
              ? computeFlowStopTiming(v, crew.groupSize)
              : null;
          return {
            id: v.id,
            name: v.name,
            category: v.category,
            isLive: v.isLive,
            serviceMode: v.serviceMode,
            equivalenceGroup: v.equivalenceGroup ?? null,
            capacityOrStations:
              v.serviceMode === 'PARALLEL_STATIONS'
                ? v.activeStations
                : v.batchCapacity,
            maxPartyCapacity:
              v.serviceMode === 'PARALLEL_STATIONS' ? 20 : v.batchCapacity,
            physicalQueue: v.physicalQueue,
            virtualQueue: v.virtualQueue,
            queuePeople: v.physicalQueue + v.virtualQueue,
            walkMinutesFromCrewOrigin: walkFromOrigin,
            estQueueWaitMin: flowTiming ? flowTiming.queueWaitMinutes : 0,
            estStayMin: flowTiming
              ? flowTiming.totalStayMinutes
              : v.serviceMinutes,
          };
        });

      const upcomingSlots = venueTimetableId
        ? Object.values(state.sessions)
            .filter(
              (s) =>
                s.venueId === venueTimetableId &&
                s.status === 'OPEN' &&
                s.checkInCutoffMin >= state.effectiveClockMin,
            )
            .sort((a, b) => a.startMin - b.startMin)
            .slice(0, 8)
        : [];

      return {
        ok: true,
        summary: `Context citit la ora ${state.effectiveClockHHMM}.`,
        snapshot: state,
        payload: {
          festivalClockHHMM: state.effectiveClockHHMM,
          festivalClockMin: state.effectiveClockMin,
          crew,
          activeBookings: myBookings,
          activeFlowPasses: myFlowPasses,
          activeStandby: myStandby,
          pendingOffers: myPendingOffers,
          scheduleDigest,
          lineup: state.effectiveLineup.map((s) => ({
            id: s.id,
            artistName: s.artistName,
            stage: s.stage,
            genre: s.genre,
            isHeadliner: Boolean(s.isHeadliner),
            startHHMM: s.startHHMM,
            endHHMM: s.endHHMM,
            startMinutes: s.startMinutes,
            endMinutes: s.endMinutes,
            appliedDelayMinutes: s.appliedDelayMinutes,
            overrideNoteRo: s.overrideNoteRo,
            temporalStatus: getSetTemporalStatus(s, state.effectiveClockMin),
          })),
          venues: filteredVenues,
          upcomingSlots,
        },
      };
    }

    case 'update_crew_plan': {
      const parsedGroupSize =
        typeof args.groupSize === 'number'
          ? args.groupSize
          : typeof args.groupSize === 'string' && args.groupSize.trim() !== ''
            ? Number(args.groupSize)
            : NaN;
      const groupSize = Number.isFinite(parsedGroupSize)
        ? Math.round(parsedGroupSize)
        : undefined;
      const parsedBuffer =
        typeof args.bufferMinutes === 'number'
          ? args.bufferMinutes
          : typeof args.bufferMinutes === 'string' &&
              args.bufferMinutes.trim() !== ''
            ? Number(args.bufferMinutes)
            : NaN;
      const bufferMinutes = Number.isFinite(parsedBuffer)
        ? Math.round(parsedBuffer)
        : undefined;
      const crewName =
        typeof args.crewName === 'string' ? args.crewName : undefined;

      let originAnchorId: FestivalZoneId | undefined;
      if (typeof args.originZoneQuery === 'string') {
        const matchedZone = matchAnchorZone(args.originZoneQuery);
        if (matchedZone) originAnchorId = matchedZone;
      }

      let boundOriginSetId: string | null | undefined;
      let manualAvailableFromMin: number | null | undefined;
      const hasStayUntilQuery =
        typeof args.stayUntilArtistOrTimeQuery === 'string' &&
        args.stayUntilArtistOrTimeQuery.trim().length > 0;
      const explicitClearStayUntil = args.clearStayUntil === true;

      const currentBoundSet = crew.boundOriginSetId
        ? state.effectiveLineup.find((s) => s.id === crew.boundOriginSetId) ??
          null
        : null;
      const currentEffectiveOrigin: FestivalZoneId =
        currentBoundSet?.stage ?? crew.originAnchorId;
      const originActuallyChanged = Boolean(
        originAnchorId && originAnchorId !== currentEffectiveOrigin,
      );

      // Only clear boundOriginSetId / manualAvailableFromMin if the crew explicitly moved
      // to a different zone without a new stay-until query, or requested clearStayUntil!
      if ((originActuallyChanged && !hasStayUntilQuery) || explicitClearStayUntil) {
        boundOriginSetId = null;
        manualAvailableFromMin = null;
      }

      const replaceOrClearMustSee =
        args.replaceMustSeeArtists === true ||
        args.clearMustSeeArtists === true;
      const nextMustSeeIds = new Set<string>(
        replaceOrClearMustSee ? [] : crew.mustSeeSetIds,
      );
      if (
        ((originActuallyChanged && !hasStayUntilQuery) || explicitClearStayUntil) &&
        crew.boundOriginSetId
      ) {
        nextMustSeeIds.delete(crew.boundOriginSetId);
      }

      if (hasStayUntilQuery) {
        const stayQ = (args.stayUntilArtistOrTimeQuery as string).trim();
        const matchedSet = matchArtistSet(stayQ, state.effectiveLineup);
        const embeddedTime = /(\d{1,2}:\d{2})/.exec(stayQ)?.[1] ?? stayQ;
        const parsedTime = parseFestivalHHMMToMinutes(embeddedTime);
        if (matchedSet) {
          if (
            crew.boundOriginSetId &&
            crew.boundOriginSetId !== matchedSet.id
          ) {
            nextMustSeeIds.delete(crew.boundOriginSetId);
          }
          boundOriginSetId = matchedSet.id;
          manualAvailableFromMin = null;
          originAnchorId = matchedSet.stage;
          nextMustSeeIds.add(matchedSet.id);
        } else if (parsedTime !== null) {
          // Check if an active set on originAnchorId finishes right around parsedTime
          const effectiveOrigin = originAnchorId ?? crew.originAnchorId;
          const setEndingAtTime = state.effectiveLineup.find(
            (s) =>
              s.stage === effectiveOrigin &&
              Math.abs(s.endMinutes - parsedTime) <= 5,
          );
          if (setEndingAtTime) {
            if (
              crew.boundOriginSetId &&
              crew.boundOriginSetId !== setEndingAtTime.id
            ) {
              nextMustSeeIds.delete(crew.boundOriginSetId);
            }
            boundOriginSetId = setEndingAtTime.id;
            manualAvailableFromMin = null;
            originAnchorId = setEndingAtTime.stage;
            nextMustSeeIds.add(setEndingAtTime.id);
          } else {
            if (crew.boundOriginSetId) {
              nextMustSeeIds.delete(crew.boundOriginSetId);
            }
            boundOriginSetId = null;
            manualAvailableFromMin = parsedTime;
          }
        }
      }

      const unmatchedArtistQueries: string[] = [];
      if (Array.isArray(args.mustSeeArtistQueries)) {
        for (const q of args.mustSeeArtistQueries) {
          if (typeof q !== 'string' || !q.trim()) continue;
          const m = matchArtistSet(q, state.effectiveLineup);
          if (m) {
            nextMustSeeIds.add(m.id);
          } else {
            unmatchedArtistQueries.push(q.trim());
          }
        }
      }

      const hasRemoveMustSee =
        Array.isArray(args.removeMustSeeArtistQueries) &&
        args.removeMustSeeArtistQueries.length > 0;
      if (Array.isArray(args.removeMustSeeArtistQueries)) {
        for (const q of args.removeMustSeeArtistQueries) {
          if (typeof q !== 'string' || !q.trim()) continue;
          const m = matchArtistSet(q, state.effectiveLineup);
          if (m) {
            nextMustSeeIds.delete(m.id);
            const effectiveBoundNow =
              boundOriginSetId !== undefined
                ? boundOriginSetId
                : crew.boundOriginSetId;
            if (effectiveBoundNow === m.id) {
              boundOriginSetId = null;
            }
          }
        }
      }

      let targetNextSetId: string | null | undefined;
      if (
        Array.isArray(args.mustSeeArtistQueries) ||
        hasRemoveMustSee ||
        replaceOrClearMustSee ||
        explicitClearStayUntil ||
        hasStayUntilQuery ||
        originAnchorId !== undefined
      ) {
        const effectiveBoundId =
          boundOriginSetId !== undefined
            ? boundOriginSetId
            : crew.boundOriginSetId;
        const effectiveBoundSet = effectiveBoundId
          ? state.effectiveLineup.find((s) => s.id === effectiveBoundId) ?? null
          : null;
        const effectiveManualMin =
          manualAvailableFromMin !== undefined
            ? manualAvailableFromMin
            : crew.manualAvailableFromMin;

        let effectiveDepartMin = state.effectiveClockMin;
        if (effectiveBoundSet) {
          effectiveDepartMin = Math.max(
            effectiveDepartMin,
            effectiveBoundSet.endMinutes,
          );
        } else {
          for (const setId of nextMustSeeIds) {
            const s = state.effectiveLineup.find((item) => item.id === setId);
            if (
              s &&
              s.startMinutes <= state.effectiveClockMin &&
              s.endMinutes >= state.effectiveClockMin
            ) {
              effectiveDepartMin = Math.max(effectiveDepartMin, s.endMinutes);
            }
          }
        }
        if (typeof effectiveManualMin === 'number') {
          effectiveDepartMin = Math.max(effectiveDepartMin, effectiveManualMin);
        }

        const upcomingMustSee = Array.from(nextMustSeeIds)
          .map((id) => state.effectiveLineup.find((s) => s.id === id))
          .filter((s): s is EffectiveArtistSet => Boolean(s))
          .filter(
            (s) =>
              s.id !== effectiveBoundId &&
              s.startMinutes >= effectiveDepartMin &&
              s.startMinutes > state.effectiveClockMin,
          )
          .sort((a, b) => a.startMinutes - b.startMinutes);

        if (upcomingMustSee.length > 0) {
          targetNextSetId = upcomingMustSee[0].id;
        } else if (
          replaceOrClearMustSee ||
          !crew.targetNextSetId ||
          !nextMustSeeIds.has(crew.targetNextSetId) ||
          (state.effectiveLineup.find((s) => s.id === crew.targetNextSetId)
            ?.startMinutes ?? 0) < effectiveDepartMin
        ) {
          targetNextSetId = null;
        }
      }

      let flexibility: CrewFlexibility | undefined;
      const rawFlex =
        typeof args.flexibility === 'string'
          ? args.flexibility.trim().toUpperCase()
          : '';
      if (
        rawFlex === 'EARLIER_PREFERRED' ||
        rawFlex === 'ANY_SAFE_SLOT' ||
        rawFlex === 'STRICT'
      ) {
        flexibility = rawFlex;
      }

      let chainedFlowVenueIds: string[] | undefined;
      if (Array.isArray(args.chainedFlowQueries)) {
        const picked: string[] = [];
        const effectiveBoundIdForOrigin =
          boundOriginSetId !== undefined
            ? boundOriginSetId
            : crew.boundOriginSetId;
        const effectiveBoundStage = effectiveBoundIdForOrigin
          ? state.effectiveLineup.find((s) => s.id === effectiveBoundIdForOrigin)
              ?.stage
          : undefined;
        const currentOriginCoords = getZoneAnchor(
          effectiveBoundStage ?? originAnchorId ?? crew.originAnchorId,
        ).coords;
        for (const fq of args.chainedFlowQueries) {
          if (typeof fq !== 'string') continue;
          const { matchedVenues } = matchFlowVenuesOrCategory(fq, state.venues);
          if (matchedVenues.length > 0) {
            const best = [...matchedVenues].sort((a, b) => {
              const ta =
                getWalkMinutesBetweenCoords(currentOriginCoords, a.coords) +
                computeFlowStopTiming(a, groupSize ?? crew.groupSize)
                  .totalStayMinutes;
              const tb =
                getWalkMinutesBetweenCoords(currentOriginCoords, b.coords) +
                computeFlowStopTiming(b, groupSize ?? crew.groupSize)
                  .totalStayMinutes;
              return ta - tb;
            })[0];
            if (best && !picked.includes(best.id)) picked.push(best.id);
          }
        }
        chainedFlowVenueIds = picked.slice(0, 3);
      }

      const cmdRes = await repository.executeCommand(
        {
          type: 'UPSERT_CREW',
          crewId,
          name: crewName,
          groupSize,
          originAnchorId,
          boundOriginSetId,
          manualAvailableFromMin,
          mustSeeSetIds: Array.from(nextMustSeeIds),
          targetNextSetId,
          bufferMinutes,
          flexibility,
          chainedFlowVenueIds,
          claimHuman: true,
        },
        nowMs,
      );

      state = cmdRes.snapshot;
      const updatedCrew = state.crews[crewId]!;
      const scheduleDigest = computeCrewScheduleDigest(state, updatedCrew);
      return {
        ok: cmdRes.ok,
        summary: `Plan actualizat (${updatedCrew.groupSize} pers., rezervă ${updatedCrew.bufferMinutes}m, ${scheduleDigest.selectedConcerts.length} concerte).`,
        snapshot: state,
        payload: {
          crew: updatedCrew,
          mustSeeArtists: scheduleDigest.selectedConcerts.map(
            (c) => c.artistName,
          ),
          mustSeeConcerts: scheduleDigest.selectedConcerts,
          unmatchedArtistQueries,
          overlapWarnings: scheduleDigest.overlapWarnings,
          pastOrStartedWarnings: scheduleDigest.pastOrStartedWarnings,
          freeWindows: scheduleDigest.freeWindows,
        },
      };
    }

    case 'evaluate_itinerary_and_slots': {
      const expQuery =
        typeof args.experienceQuery === 'string' ? args.experienceQuery : '';
      const equivGroup =
        expQuery === 'video-booth' ||
        expQuery === 'vr-arena' ||
        expQuery === 'giant-wheel' ||
        expQuery === 'sneaker-custom'
          ? expQuery
          : matchEquivalenceGroup(expQuery);

      const flowQueries = Array.isArray(args.flowStopQueries)
        ? args.flowStopQueries.filter((x): x is string => typeof x === 'string')
        : [];

      const flowWindow = resolveCrewFlowWindow({
        crew,
        effectiveClockMin: state.effectiveClockMin,
        effectiveLineup: state.effectiveLineup,
      });
      const originCoords = flowWindow.originCoords;
      const nextSet = flowWindow.nextConcertSet;
      const nextStageCoords = nextSet ? STAGE_ANCHORS[nextSet.stage].coords : null;

      const evaluatedFlows: Array<Record<string, unknown>> = [];
      const overrideFlowIds: string[] = [];

      for (const fq of flowQueries) {
        const { matchedVenues } = matchFlowVenuesOrCategory(fq, state.venues);
        const ranked = matchedVenues
          .map((v) => {
            const walkTo = getWalkMinutesBetweenCoords(originCoords, v.coords);
            const timing = computeFlowStopTiming(v, crew.groupSize);
            const walkOnward = nextStageCoords
              ? getWalkMinutesBetweenCoords(v.coords, nextStageCoords)
              : 0;
            return {
              venueId: v.id,
              venueName: v.name,
              category: v.category,
              walkToMinutes: walkTo,
              stayMinutes: timing.totalStayMinutes,
              walkToNextStageMinutes: walkOnward,
              totalMinutes: walkTo + timing.totalStayMinutes + walkOnward,
            };
          })
          .sort((a, b) => a.totalMinutes - b.totalMinutes);

        if (ranked[0]) {
          evaluatedFlows.push(...ranked.slice(0, 2));
          overrideFlowIds.push(ranked[0].venueId);
        }
      }

      if (!equivGroup) {
        return {
          ok: true,
          summary: `Evaluate ${evaluatedFlows.length} opțiuni de coadă continuă.`,
          snapshot: state,
          payload: {
            flowRecommendations: evaluatedFlows,
          },
        };
      }

      const matchingSessions = Object.values(state.sessions)
        .filter(
          (s) =>
            s.equivalenceGroup === equivGroup &&
            s.status === 'OPEN' &&
            s.checkInCutoffMin >= state.effectiveClockMin,
        )
        .sort((a, b) => a.startMin - b.startMin);

      const openFeasible: Array<Record<string, unknown>> = [];
      const standbyCompatible: Array<Record<string, unknown>> = [];
      const infeasibleDiagnostics: Array<Record<string, unknown>> = [];

      for (const sess of matchingSessions.slice(0, 14)) {
        const ev = verifySlotFeasibility({
          crew,
          session: sess,
          venues: state.venues,
          bookings: state.bookings,
          sessions: state.sessions,
          swapEscrows: state.swapEscrows,
          effectiveClockMin: state.effectiveClockMin,
          effectiveLineup: state.effectiveLineup,
          overrideFlowVenueIds:
            overrideFlowIds.length > 0 ? overrideFlowIds : undefined,
        });

        const item = {
          sessionId: sess.id,
          venueId: sess.venueId,
          venueName: sess.venueName,
          startHHMM: sess.startHHMM,
          endHHMM: sess.endHHMM,
          cutoffHHMM: sess.cutoffHHMM,
          availableSeats: ev.availableSeats,
          capacity: sess.capacity,
          walkMinutesToSession: ev.walkMinutesToSession,
          cutoffMarginMin: ev.cutoffMarginMin,
          concertMarginMin: ev.concertMarginMin,
          nextConcert: ev.nextConcertSet?.artistName ?? null,
          reasonRo: ev.reasonRo,
          relaxations: ev.relaxations,
        };

        if (ev.feasible) {
          openFeasible.push(item);
        } else if (ev.eligibleForStandby) {
          standbyCompatible.push(item);
        } else if (infeasibleDiagnostics.length < 5) {
          infeasibleDiagnostics.push(item);
        }
      }

      return {
        ok: true,
        summary: `Verificat ${equivGroup}: ${openFeasible.length} sesiuni libere compatibile, ${standbyCompatible.length} ocupate dar eligibile Standby.`,
        snapshot: state,
        payload: {
          equivalenceGroup: equivGroup,
          groupSize: crew.groupSize,
          openFeasibleSlots: openFeasible.slice(0, 5),
          fullButStandbyEligibleSlots: standbyCompatible.slice(0, 5),
          infeasibleSamples: infeasibleDiagnostics,
          flowRecommendations: evaluatedFlows,
        },
      };
    }

    case 'book_session_or_join_standby': {
      const explicitSessionId =
        typeof args.sessionId === 'string' ? args.sessionId.trim() : '';
      const expQuery =
        typeof args.experienceQuery === 'string' ? args.experienceQuery : '';
      const joinStandbyIfFull = args.joinStandbyIfFull !== false;

      let targetSession: SessionSlot | null = explicitSessionId
        ? state.sessions[explicitSessionId] ?? null
        : null;

      const equivGroup =
        targetSession?.equivalenceGroup ??
        (expQuery === 'video-booth' ||
        expQuery === 'vr-arena' ||
        expQuery === 'giant-wheel' ||
        expQuery === 'sneaker-custom'
          ? expQuery
          : matchEquivalenceGroup(expQuery) ?? 'video-booth');

      const allGroupSessions = Object.values(state.sessions)
        .filter(
          (s) =>
            s.equivalenceGroup === equivGroup &&
            s.status === 'OPEN' &&
            s.checkInCutoffMin >= state.effectiveClockMin,
        )
        .sort((a, b) => a.startMin - b.startMin);

      // Check atomic max-capacity constraint first
      if (allGroupSessions.length > 0) {
        const maxCap = Math.max(...allGroupSessions.map((s) => s.capacity));
        if (crew.groupSize > maxCap) {
          const biggerAlts = state.venues
            .filter(
              (v) =>
                v.isLive &&
                v.equivalenceGroup &&
                v.batchCapacity >= crew.groupSize,
            )
            .map((v) => `${v.name} (max ${v.batchCapacity} pers.)`);

          return {
            ok: false,
            summary: `Capacitate depășită (${crew.groupSize} pers. > max ${maxCap}).`,
            snapshot: state,
            payload: {
              booked: false,
              joinedStandby: false,
              capacityExceeded: true,
              error: `Grupul are ${crew.groupSize} persoane, iar capacitatea maximă pe sesiune aici este ${maxCap} persoane (nu despărțim grupul).`,
              alternativeLargerExperiences: biggerAlts,
            },
          };
        }
      }

      // Pick best open feasible session if none explicitly passed (or if explicit one is full)
      let chosenOpenSession: SessionSlot | null = null;
      if (targetSession) {
        const ev = verifySlotFeasibility({
          crew,
          session: targetSession,
          venues: state.venues,
          bookings: state.bookings,
          sessions: state.sessions,
          swapEscrows: state.swapEscrows,
          effectiveClockMin: state.effectiveClockMin,
          effectiveLineup: state.effectiveLineup,
        });
        if (ev.feasible) chosenOpenSession = targetSession;
      }

      if (!chosenOpenSession) {
        let bestScore = -Infinity;
        for (const sess of allGroupSessions) {
          const ev = verifySlotFeasibility({
            crew,
            session: sess,
            venues: state.venues,
            bookings: state.bookings,
            sessions: state.sessions,
            swapEscrows: state.swapEscrows,
            effectiveClockMin: state.effectiveClockMin,
            effectiveLineup: state.effectiveLineup,
            computeRelaxations: false,
          });
          if (!ev.feasible) continue;
          // Prefer earliest safe slot with lower walk time
          const score = -sess.startMin * 2 - ev.totalWalkMinutes;
          if (score > bestScore) {
            bestScore = score;
            chosenOpenSession = sess;
          }
        }
      }

      if (chosenOpenSession) {
        const bookRes = await repository.executeCommand(
          {
            type: 'BOOK_SESSION',
            crewId,
            sessionId: chosenOpenSession.id,
          },
          nowMs,
        );
        state = bookRes.snapshot;
        if (bookRes.ok && bookRes.booking) {
          uiDirectives.activeTab = 'map';
          uiDirectives.focusVenueIds = [
            chosenOpenSession.venueId,
            ...crew.chainedFlowVenueIds,
          ];
          uiDirectives.highlightSessionId = chosenOpenSession.id;
          return {
            ok: true,
            summary: `Rezervat ${chosenOpenSession.venueName} ${chosenOpenSession.startHHMM}–${chosenOpenSession.endHHMM} (${bookRes.booking.passCode}).`,
            snapshot: state,
            payload: {
              booked: true,
              booking: bookRes.booking,
              session: chosenOpenSession,
            },
          };
        }
      }

      // If no open slot fits, join Standby across equivalenceGroup if temporally compatible slots exist!
      if (joinStandbyIfFull) {
        const stbRes = await repository.executeCommand(
          {
            type: 'CREATE_STANDBY',
            crewId,
            equivalenceGroup: equivGroup,
          },
          nowMs,
        );
        state = stbRes.snapshot;
        if (stbRes.ok && stbRes.standbyRequest) {
          const groupVenueIds = state.venues
            .filter((v) => v.equivalenceGroup === equivGroup)
            .map((v) => v.id);
          uiDirectives.activeTab = 'map';
          uiDirectives.focusVenueIds = [
            ...groupVenueIds.slice(0, 1),
            ...crew.chainedFlowVenueIds,
          ];
          const pendingOffer = Object.values(state.swapEscrows).find(
            (e) =>
              e.status === 'PENDING' && e.hops.some((h) => h.crewId === crewId),
          );

          return {
            ok: true,
            summary: pendingOffer
              ? `Înscris în așteptare și am găsit imediat o propunere de loc!`
              : `Înscris în așteptare pe ${equivGroup} (${crew.groupSize} pers.).`,
            snapshot: state,
            payload: {
              booked: false,
              joinedStandby: true,
              standbyRequest: stbRes.standbyRequest,
              immediateOfferFound: Boolean(pendingOffer),
              pendingOffer: pendingOffer ?? null,
            },
          };
        }

        return {
          ok: false,
          summary: stbRes.ok ? 'Nu s-a putut rezerva.' : stbRes.error,
          snapshot: state,
          payload: {
            booked: false,
            joinedStandby: false,
            error: stbRes.ok ? 'Nu s-a putut rezerva.' : stbRes.error,
          },
        };
      }

      return {
        ok: false,
        summary: 'Toate sesiunile compatibile sunt ocupate în acest moment.',
        snapshot: state,
        payload: {
          booked: false,
          joinedStandby: false,
          error: 'Toate sesiunile compatibile sunt ocupate momentan.',
        },
      };
    }

    case 'create_queue_route': {
      const stopQueries = Array.isArray(args.stopQueries)
        ? args.stopQueries.filter((s): s is string => typeof s === 'string')
        : [];
      const requestedWinIdx =
        typeof args.windowIndex === 'number' && Number.isInteger(args.windowIndex)
          ? args.windowIndex
          : null;
      const flowWindow = resolveCrewFlowWindow({
        crew,
        effectiveClockMin: state.effectiveClockMin,
        effectiveLineup: state.effectiveLineup,
      });
      const scheduleDigest = computeCrewScheduleDigest(state, crew);

      const pickStopsAndDuration = (
        startOriginCoords: MapCoordinate,
        endStage: EffectiveArtistSet['stage'] | null,
      ) => {
        const endCoords = endStage ? STAGE_ANCHORS[endStage].coords : null;
        const pickedIds: string[] = [];
        let cursor = startOriginCoords;
        let totalMinutes = 0;

        for (let i = 0; i < stopQueries.length; i++) {
          const q = stopQueries[i]!;
          const isFinalQuery = i === stopQueries.length - 1;
          const directById = state.venues.find(
            (v) =>
              v.id === q && v.isLive && v.serviceMode === 'PARALLEL_STATIONS',
          );
          if (directById && !pickedIds.includes(directById.id)) {
            pickedIds.push(directById.id);
            totalMinutes +=
              getWalkMinutesBetweenCoords(cursor, directById.coords) +
              computeFlowStopTiming(directById, crew.groupSize).totalStayMinutes;
            cursor = directById.coords;
            continue;
          }
          const { matchedVenues } = matchFlowVenuesOrCategory(q, state.venues);
          const candidates = matchedVenues.filter(
            (v) => !pickedIds.includes(v.id),
          );
          if (candidates.length > 0) {
            const fastest = [...candidates].sort((a, b) => {
              const onwardA =
                isFinalQuery && endCoords
                  ? getWalkMinutesBetweenCoords(a.coords, endCoords)
                  : 0;
              const onwardB =
                isFinalQuery && endCoords
                  ? getWalkMinutesBetweenCoords(b.coords, endCoords)
                  : 0;
              const ta =
                getWalkMinutesBetweenCoords(cursor, a.coords) +
                computeFlowStopTiming(a, crew.groupSize).totalStayMinutes +
                onwardA;
              const tb =
                getWalkMinutesBetweenCoords(cursor, b.coords) +
                computeFlowStopTiming(b, crew.groupSize).totalStayMinutes +
                onwardB;
              return ta - tb;
            })[0]!;
            pickedIds.push(fastest.id);
            totalMinutes +=
              getWalkMinutesBetweenCoords(cursor, fastest.coords) +
              computeFlowStopTiming(fastest, crew.groupSize).totalStayMinutes;
            cursor = fastest.coords;
          }
        }
        if (pickedIds.length > 0 && endCoords) {
          totalMinutes += getWalkMinutesBetweenCoords(cursor, endCoords);
        }
        return { pickedVenueIds: pickedIds, totalMinutes };
      };

      let effectiveOriginAnchorId = flowWindow.originAnchorId;
      let departMin = flowWindow.departMin;
      let effectiveNextStage: EffectiveArtistSet['stage'] | null =
        flowWindow.nextConcertSet?.stage ?? null;
      let targetArrivalMin = flowWindow.targetStageArrivalMin;
      let usableBudgetMinutes = flowWindow.usableBudgetMinutes;

      const explicitWin =
        requestedWinIdx !== null
          ? scheduleDigest.freeWindows.find(
              (w) => w.windowIndex === requestedWinIdx,
            )
          : undefined;

      let pickedResult: { pickedVenueIds: string[]; totalMinutes: number };
      if (explicitWin) {
        effectiveOriginAnchorId = explicitWin.fromZone;
        departMin = explicitWin.fromMin;
        effectiveNextStage = explicitWin.toStage;
        targetArrivalMin = explicitWin.targetStageArrivalMin;
        usableBudgetMinutes = explicitWin.usableBudgetMinutes;
        pickedResult = pickStopsAndDuration(
          getZoneAnchor(effectiveOriginAnchorId).coords,
          effectiveNextStage,
        );
      } else {
        pickedResult = pickStopsAndDuration(
          flowWindow.originCoords,
          effectiveNextStage,
        );
        // If there is not enough time before an imminent first concert (no boundOriginSetId/manualAvailableFromMin),
        // automatically anchor to the first inter-concert break where the requested stop fits!
        if (
          pickedResult.pickedVenueIds.length > 0 &&
          !crew.boundOriginSetId &&
          crew.manualAvailableFromMin === null &&
          flowWindow.departMin === state.effectiveClockMin &&
          usableBudgetMinutes !== null &&
          pickedResult.totalMinutes > usableBudgetMinutes &&
          scheduleDigest.freeWindows.length > 1
        ) {
          for (const altWin of scheduleDigest.freeWindows.slice(1)) {
            const altPicked = pickStopsAndDuration(
              getZoneAnchor(altWin.fromZone).coords,
              altWin.toStage,
            );
            if (
              altPicked.pickedVenueIds.length > 0 &&
              altPicked.totalMinutes <= altWin.usableBudgetMinutes
            ) {
              effectiveOriginAnchorId = altWin.fromZone;
              departMin = altWin.fromMin;
              effectiveNextStage = altWin.toStage;
              targetArrivalMin = altWin.targetStageArrivalMin;
              usableBudgetMinutes = altWin.usableBudgetMinutes;
              pickedResult = altPicked;
              break;
            }
          }
        }
      }

      const { pickedVenueIds } = pickedResult;

      if (pickedVenueIds.length === 0) {
        return {
          ok: false,
          summary: 'Nu am găsit opriri active pentru coadă.',
          snapshot: state,
          payload: { error: 'Nu am găsit opriri active potrivite.' },
        };
      }

      const fpRes = await repository.executeCommand(
        {
          type: 'CREATE_FLOW_PASS',
          crewId,
          stopVenueIds: pickedVenueIds,
          originAnchorId: effectiveOriginAnchorId,
          nextStage: effectiveNextStage,
          targetArrivalMin,
          usableBudgetMinutes,
        },
        nowMs,
      );
      state = fpRes.snapshot;

      if (fpRes.ok && fpRes.flowPass) {
        uiDirectives.activeTab = 'map';
        uiDirectives.focusVenueIds = pickedVenueIds;
        return {
          ok: true,
          summary: `Traseu creat: ${fpRes.flowPass.stops.map((s) => s.venueName).join(' → ')} (${fpRes.flowPass.passCode}).`,
          snapshot: state,
          payload: {
            flowPass: fpRes.flowPass,
            originAnchorId: effectiveOriginAnchorId,
            departMin,
            departHHMM: formatFestivalMinutes(departMin),
            targetArrivalMin,
            usableBudgetMinutes,
            estimatedRouteMinutes: pickedResult.totalMinutes,
          },
        };
      }

      return {
        ok: false,
        summary: fpRes.ok ? 'Eroare la traseu.' : fpRes.error,
        snapshot: state,
        payload: {
          error: fpRes.ok ? 'Eroare la traseu.' : fpRes.error,
        },
      };
    }

    case 'respond_to_swap_offer': {
      const rawDecision = String(args.decision ?? '')
        .trim()
        .toUpperCase();
      const decision = /^(DECLINE|REFUSE|REJECT|REFUZ|REFUZA|NU|NO)$/.test(
        rawDecision,
      )
        ? 'DECLINE'
        : /^(ACCEPT|ACCEPTA|ACCEPTAM|CONFIRM|CONFIRMAM|YES|DA|OK|OKAY)$/.test(
              rawDecision,
            )
          ? 'ACCEPT'
          : null;
      if (!decision) {
        return {
          ok: false,
          summary: 'Decizie nevalidă (folosește ACCEPT sau DECLINE).',
          snapshot: state,
          payload: {
            error: 'Decizia trebuie să fie ACCEPT sau DECLINE.',
          },
        };
      }
      const explicitEscrowId =
        typeof args.escrowId === 'string' ? args.escrowId.trim() : '';

      const targetEscrow = explicitEscrowId
        ? state.swapEscrows[explicitEscrowId]
        : Object.values(state.swapEscrows).find(
            (e) =>
              e.status === 'PENDING' && e.hops.some((h) => h.crewId === crewId),
          );

      if (!targetEscrow) {
        return {
          ok: false,
          summary: 'Nu există nicio propunere activă în așteptare.',
          snapshot: state,
          payload: {
            error: 'Nu ai nicio notificare de loc/schimb activă în acest moment.',
          },
        };
      }

      const respRes = await repository.executeCommand(
        {
          type: 'RESPOND_ESCROW',
          escrowId: targetEscrow.id,
          crewId,
          decision,
        },
        nowMs,
      );
      state = respRes.snapshot;

      if (respRes.ok) {
        const myHop = targetEscrow.hops.find((h) => h.crewId === crewId);
        if (decision === 'ACCEPT' && myHop) {
          uiDirectives.focusVenueIds = [myHop.toVenueId];
        }
        return {
          ok: true,
          summary: respRes.messageRo,
          snapshot: state,
          payload: {
            messageRo: respRes.messageRo,
            escrowStatus: state.swapEscrows[targetEscrow.id]?.status,
          },
        };
      }

      return {
        ok: false,
        summary: respRes.error,
        snapshot: state,
        payload: { error: respRes.error },
      };
    }

    case 'manage_active_passes': {
      const rawAction = String(args.action ?? '')
        .trim()
        .toUpperCase();
      const targetId =
        typeof args.targetId === 'string' ? args.targetId.trim() : '';
      const targetQuery =
        typeof args.venueOrExperienceQuery === 'string'
          ? args.venueOrExperienceQuery.trim()
          : '';
      const newVenueQuery =
        typeof args.newVenueQuery === 'string'
          ? args.newVenueQuery.trim()
          : '';
      const normTargetQ = normalizeText(targetQuery);
      const targetEquiv = targetQuery
        ? matchEquivalenceGroup(targetQuery)
        : null;

      if (rawAction === 'CANCEL_BOOKING') {
        const myConfirmed = Object.values(state.bookings).filter(
          (b) => b.crewId === crewId && b.status === 'CONFIRMED',
        );
        const match =
          myConfirmed.find(
            (b) =>
              (targetId &&
                (b.id === targetId ||
                  b.passCode.toUpperCase() === targetId.toUpperCase())) ||
              (normTargetQ &&
                (b.venueId === normTargetQ ||
                  normalizeText(b.venueName).includes(normTargetQ))) ||
              (targetEquiv &&
                state.sessions[b.sessionId]?.equivalenceGroup === targetEquiv),
          ) ?? (myConfirmed.length === 1 ? myConfirmed[0] : undefined);

        if (!match) {
          return {
            ok: false,
            summary:
              myConfirmed.length === 0
                ? 'Nu ai nicio rezervare activă de anulat.'
                : 'Specifică ce rezervare vrei să anulezi.',
            snapshot: state,
            payload: {
              cancelled: false,
              activeBookings: myConfirmed,
              error:
                myConfirmed.length === 0
                  ? 'Nu există nicio rezervare activă pentru acest grup.'
                  : 'Aveți mai multe rezervări active; specifică locația sau codul.',
            },
          };
        }

        const res = await repository.executeCommand(
          {
            type: 'CANCEL_BOOKING',
            bookingId: match.id,
            actorCrewId: crewId,
          },
          nowMs,
        );
        state = res.snapshot;
        return {
          ok: res.ok,
          summary: res.ok
            ? `Rezervarea la ${match.venueName} (${match.passCode}) a fost anulată.`
            : res.error,
          snapshot: state,
          payload: res.ok
            ? {
                cancelled: true,
                cancelledBookingId: match.id,
                venueName: match.venueName,
                passCode: match.passCode,
              }
            : { cancelled: false, error: res.error },
        };
      }

      if (rawAction === 'CANCEL_STANDBY') {
        const myStandbys = Object.values(state.standbyRequests).filter(
          (r) =>
            r.crewId === crewId &&
            (r.status === 'WAITING' || r.status === 'OFFER_PENDING'),
        );
        const match =
          myStandbys.find(
            (r) =>
              (targetId && r.id === targetId) ||
              (targetEquiv && r.equivalenceGroup === targetEquiv) ||
              (normTargetQ && r.equivalenceGroup.includes(normTargetQ)),
          ) ?? (myStandbys.length === 1 ? myStandbys[0] : undefined);

        if (!match) {
          return {
            ok: false,
            summary: 'Nu ai nicio cerere de așteptare activă.',
            snapshot: state,
            payload: {
              cancelled: false,
              error: 'Nu există nicio cerere de așteptare activă.',
            },
          };
        }

        const res = await repository.executeCommand(
          {
            type: 'CANCEL_STANDBY',
            standbyRequestId: match.id,
            actorCrewId: crewId,
          },
          nowMs,
        );
        state = res.snapshot;
        return {
          ok: res.ok,
          summary: res.ok
            ? `Așteptarea pentru ${match.equivalenceGroup} a fost anulată.`
            : res.error,
          snapshot: state,
          payload: res.ok
            ? {
                cancelled: true,
                cancelledStandbyId: match.id,
                equivalenceGroup: match.equivalenceGroup,
              }
            : { cancelled: false, error: res.error },
        };
      }

      if (rawAction === 'CANCEL_QUEUE_ROUTE') {
        const myActiveFlows = Object.values(state.flowPasses).filter(
          (fp) => fp.crewId === crewId && fp.status === 'ACTIVE',
        );
        const match =
          myActiveFlows.find(
            (fp) =>
              targetId &&
              (fp.id === targetId ||
                fp.passCode.toUpperCase() === targetId.toUpperCase()),
          ) ?? myActiveFlows[0];

        if (!match) {
          return {
            ok: false,
            summary: 'Nu ai niciun traseu de coadă activ.',
            snapshot: state,
            payload: {
              cancelled: false,
              error: 'Nu există niciun traseu de coadă activ.',
            },
          };
        }

        const res = await repository.executeCommand(
          {
            type: 'CANCEL_FLOW_PASS',
            flowPassId: match.id,
            actorCrewId: crewId,
          },
          nowMs,
        );
        state = res.snapshot;
        return {
          ok: res.ok,
          summary: res.ok
            ? `Traseul de coadă (${match.passCode}) a fost anulat.`
            : res.error,
          snapshot: state,
          payload: res.ok
            ? {
                cancelled: true,
                cancelledFlowPassId: match.id,
                passCode: match.passCode,
              }
            : { cancelled: false, error: res.error },
        };
      }

      if (rawAction === 'CANCEL_ALL_PASSES') {
        const cancelledItems: string[] = [];
        for (const fp of Object.values(state.flowPasses)) {
          if (fp.crewId === crewId && fp.status === 'ACTIVE') {
            const r = await repository.executeCommand(
              {
                type: 'CANCEL_FLOW_PASS',
                flowPassId: fp.id,
                actorCrewId: crewId,
              },
              nowMs,
            );
            state = r.snapshot;
            if (r.ok) cancelledItems.push(`traseu ${fp.passCode}`);
          }
        }
        for (const bk of Object.values(state.bookings)) {
          if (bk.crewId === crewId && bk.status === 'CONFIRMED') {
            const r = await repository.executeCommand(
              {
                type: 'CANCEL_BOOKING',
                bookingId: bk.id,
                actorCrewId: crewId,
              },
              nowMs,
            );
            state = r.snapshot;
            if (r.ok)
              cancelledItems.push(`${bk.venueName} (${bk.passCode})`);
          }
        }
        for (const stb of Object.values(state.standbyRequests)) {
          if (
            stb.crewId === crewId &&
            (stb.status === 'WAITING' || stb.status === 'OFFER_PENDING')
          ) {
            const r = await repository.executeCommand(
              {
                type: 'CANCEL_STANDBY',
                standbyRequestId: stb.id,
                actorCrewId: crewId,
              },
              nowMs,
            );
            state = r.snapshot;
            if (r.ok)
              cancelledItems.push(`așteptare ${stb.equivalenceGroup}`);
          }
        }
        return {
          ok: true,
          summary:
            cancelledItems.length > 0
              ? `Anulate: ${cancelledItems.join(', ')}.`
              : 'Nu aveai bilete sau trasee active.',
          snapshot: state,
          payload: {
            cancelled: cancelledItems.length > 0,
            cancelledItems,
          },
        };
      }

      if (rawAction === 'REROUTE_QUEUE_STOP') {
        const activeFp = Object.values(state.flowPasses).find(
          (fp) =>
            fp.crewId === crewId &&
            fp.status === 'ACTIVE' &&
            (!targetId ||
              fp.id === targetId ||
              fp.passCode.toUpperCase() === targetId.toUpperCase()),
        );
        if (!activeFp) {
          return {
            ok: false,
            summary: 'Nu există un traseu de coadă activ pentru rerutare.',
            snapshot: state,
            payload: {
              rerouted: false,
              error: 'Nu aveți un traseu de coadă activ.',
            },
          };
        }

        const enRouteStops = activeFp.stops.filter(
          (s) => s.status === 'EN_ROUTE',
        );
        const oldStop =
          enRouteStops.find(
            (s) =>
              normTargetQ &&
              (s.venueId === normTargetQ ||
                normalizeText(s.venueName).includes(normTargetQ)),
          ) ?? enRouteStops[0];

        if (!oldStop) {
          return {
            ok: false,
            summary: 'Toate opririle din traseu au fost deja parcurse.',
            snapshot: state,
            payload: {
              rerouted: false,
              error: 'Nu mai există opriri EN_ROUTE pe traseul actual.',
            },
          };
        }

        const oldVenue = state.venues.find((v) => v.id === oldStop.venueId);
        const existingVenueIds = new Set(activeFp.stops.map((s) => s.venueId));
        const flowWindow = resolveCrewFlowWindow({
          crew,
          effectiveClockMin: state.effectiveClockMin,
          effectiveLineup: state.effectiveLineup,
        });

        let candidateReplacement: LiveVenue | undefined;
        if (newVenueQuery) {
          const direct = state.venues.find(
            (v) =>
              v.isLive &&
              v.serviceMode === 'PARALLEL_STATIONS' &&
              v.id !== oldStop.venueId &&
              (v.id === newVenueQuery ||
                normalizeText(v.name).includes(normalizeText(newVenueQuery))),
          );
          if (direct) {
            candidateReplacement = direct;
          } else {
            const { matchedVenues } = matchFlowVenuesOrCategory(
              newVenueQuery,
              state.venues,
            );
            candidateReplacement = matchedVenues.find(
              (v) => v.id !== oldStop.venueId && !existingVenueIds.has(v.id),
            );
          }
        }

        if (!candidateReplacement && oldVenue) {
          const sameCategoryAlts = state.venues.filter(
            (v) =>
              v.isLive &&
              v.serviceMode === 'PARALLEL_STATIONS' &&
              v.category === oldVenue.category &&
              v.id !== oldVenue.id &&
              !existingVenueIds.has(v.id),
          );
          candidateReplacement = [...sameCategoryAlts].sort((a, b) => {
            const ta =
              getWalkMinutesBetweenCoords(flowWindow.originCoords, a.coords) +
              computeFlowStopTiming(a, crew.groupSize).totalStayMinutes;
            const tb =
              getWalkMinutesBetweenCoords(flowWindow.originCoords, b.coords) +
              computeFlowStopTiming(b, crew.groupSize).totalStayMinutes;
            return ta - tb;
          })[0];
        }

        if (!candidateReplacement) {
          return {
            ok: false,
            summary: 'Nu am găsit o locație alternativă activă pentru schimbare.',
            snapshot: state,
            payload: {
              rerouted: false,
              error: 'Nu există o alternativă activă disponibilă.',
            },
          };
        }

        const rrRes = await repository.executeCommand(
          {
            type: 'REROUTE_FLOW_PASS',
            flowPassId: activeFp.id,
            actorCrewId: crewId,
            oldVenueId: oldStop.venueId,
            newVenueId: candidateReplacement.id,
          },
          nowMs,
        );
        state = rrRes.snapshot;
        if (rrRes.ok && rrRes.flowPass) {
          uiDirectives.activeTab = 'map';
          uiDirectives.focusVenueIds = rrRes.flowPass.stops.map(
            (s) => s.venueId,
          );
          return {
            ok: true,
            summary: `Traseu rerutat pe ${candidateReplacement.name} (${rrRes.flowPass.passCode}).`,
            snapshot: state,
            payload: {
              rerouted: true,
              oldVenueName: oldStop.venueName,
              newVenueName: candidateReplacement.name,
              flowPass: rrRes.flowPass,
            },
          };
        }
        return {
          ok: false,
          summary: rrRes.ok ? 'Eroare la rerutare.' : rrRes.error,
          snapshot: state,
          payload: {
            rerouted: false,
            error: rrRes.ok ? 'Eroare la rerutare.' : rrRes.error,
          },
        };
      }

      return {
        ok: false,
        summary: `Acțiune necunoscută în manage_active_passes: ${rawAction}`,
        snapshot: state,
        payload: {
          error:
            'Acțiunea trebuie să fie CANCEL_BOOKING, CANCEL_STANDBY, CANCEL_QUEUE_ROUTE, REROUTE_QUEUE_STOP sau CANCEL_ALL_PASSES.',
        },
      };
    }

    case 'focus_map_route': {
      const validVenueIds = Array.isArray(args.venueIds)
        ? args.venueIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          )
        : [];
      const alreadyFocusedMap =
        uiDirectives.activeTab === 'map' &&
        (uiDirectives.focusVenueIds?.length ?? 0) > 0;

      if (validVenueIds.length > 0) {
        uiDirectives.focusVenueIds = validVenueIds;
      }
      if (
        !alreadyFocusedMap &&
        (args.activeTab === 'map' ||
          args.activeTab === 'schedule' ||
          args.activeTab === 'select')
      ) {
        uiDirectives.activeTab = args.activeTab;
      } else {
        uiDirectives.activeTab = 'map';
      }
      if (
        typeof args.highlightSessionId === 'string' &&
        args.highlightSessionId.trim().length > 0
      ) {
        uiDirectives.highlightSessionId = args.highlightSessionId.trim();
      }
      return {
        ok: true,
        summary: 'Harta 3D a fost focalizată pe traseu.',
        snapshot: state,
        payload: { uiDirectives },
      };
    }

    default:
      return {
        ok: false,
        summary: `Tool necunoscut: ${toolName}`,
        snapshot: state,
        payload: { error: `Unknown tool: ${toolName}` },
      };
  }
}

export function formatTimeHelper(mins: number): string {
  return formatFestivalMinutes(mins);
}
