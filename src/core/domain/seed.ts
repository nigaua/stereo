import {
  createHybridCatalogVenues,
  formatFestivalMinutes,
  type LiveVenue,
} from '../../data/mockVenues.js';
import {
  computeEffectiveFestivalMinutes,
  computeEffectiveLineup,
  computeFestivalKpiSummary,
  createDefaultFestivalClock,
  FESTIVAL_END_MIN,
  mintUniqueBookingPassCode,
  PRIME_TIME_DEFAULT_MIN,
} from './clockAndLineup.js';
import type {
  BookingPass,
  CrewProfile,
  FestivalStateSnapshot,
  SessionSlot,
} from './types.js';

interface TimetableSpec {
  venueId: string;
  firstStartMin: number;
  durationMin: number;
  cadenceMin: number;
}

const TIMETABLE_SPECS: readonly TimetableSpec[] = [
  {
    venueId: 'music-video-booth-west',
    firstStartMin: 965, // 16:05 -> includes 19:20, 19:35, 19:50, 20:05 ...
    durationMin: 10,
    cadenceMin: 15,
  },
  {
    venueId: 'music-video-booth-east',
    firstStartMin: 965, // 16:05 -> includes 19:20, 19:35, 19:50, 20:05 ...
    durationMin: 10,
    cadenceMin: 15,
  },
  {
    venueId: 'vr-laser-arena',
    firstStartMin: 960, // 16:00 -> includes 19:20, 19:40, 20:00 ...
    durationMin: 15,
    cadenceMin: 20,
  },
  {
    venueId: 'nibiru-giant-wheel',
    firstStartMin: 965, // 16:05
    durationMin: 12,
    cadenceMin: 15,
  },
  {
    venueId: 'custom-sneaker-bar',
    firstStartMin: 970, // 16:10
    durationMin: 15,
    cadenceMin: 20,
  },
];

export function buildSessionId(venueId: string, startMin: number): string {
  return `sess__${venueId}__${startMin}`;
}

export function generateTimetableSessions(
  venues: readonly LiveVenue[],
  effectiveClockMin: number,
): Record<string, SessionSlot> {
  const sessions: Record<string, SessionSlot> = {};
  const venueById = new Map(venues.map((v) => [v.id, v]));

  for (const spec of TIMETABLE_SPECS) {
    const venue = venueById.get(spec.venueId);
    if (!venue || !venue.equivalenceGroup) continue;

    for (
      let startMin = spec.firstStartMin;
      startMin + spec.durationMin <= FESTIVAL_END_MIN - 10;
      startMin += spec.cadenceMin
    ) {
      const endMin = startMin + spec.durationMin;
      const checkInCutoffMin = startMin - 3;
      const id = buildSessionId(venue.id, startMin);

      let status: SessionSlot['status'] = 'OPEN';
      if (effectiveClockMin >= endMin) {
        status = 'COMPLETED';
      } else if (effectiveClockMin >= startMin) {
        status = 'IN_PROGRESS';
      }

      sessions[id] = {
        id,
        venueId: venue.id,
        venueName: venue.name,
        equivalenceGroup: venue.equivalenceGroup,
        startMin,
        endMin,
        checkInCutoffMin,
        startHHMM: formatFestivalMinutes(startMin),
        endHHMM: formatFestivalMinutes(endMin),
        cutoffHHMM: formatFestivalMinutes(checkInCutoffMin),
        capacity: venue.batchCapacity,
        walkInSpotsTaken: 0,
        status,
      };
    }
  }

  return sessions;
}

/**
 * Creates a strict Cold Start hybrid snapshot (0/14 venues live, 0 bookings, 0 ambient crews).
 */
export function createColdStartFestivalState(
  nowMs = Date.now(),
  preserveIssuedPassCodes: string[] = [],
  preserveVersion = 1,
): FestivalStateSnapshot {
  const clock = createDefaultFestivalClock(nowMs, PRIME_TIME_DEFAULT_MIN);
  const effectiveClockMin = computeEffectiveFestivalMinutes(clock, nowMs);
  const effectiveClockHHMM = formatFestivalMinutes(effectiveClockMin);
  const venues = createHybridCatalogVenues(nowMs, false);
  const effectiveLineup = computeEffectiveLineup({});

  return {
    version: preserveVersion,
    serverNowMs: nowMs,
    effectiveClockMin,
    effectiveClockHHMM,
    clock,
    opsConfig: {
      ambientAutoResponse: true,
    },
    stageOverrides: {},
    effectiveLineup,
    venues,
    sessions: {},
    crews: {},
    bookings: {},
    flowPasses: {},
    standbyRequests: {},
    swapEscrows: {},
    checkIns: {},
    issuedPassCodes: [...preserveIssuedPassCodes],
    issuedJoinCodes: [],
    declinedChainSignatures: [],
    duplicateScansBlockedCount: 0,
    solverTraces: [],
    kpiSummary: {
      totalBookedSeats: 0,
      verifiedArrivedHeadcount: 0,
      walkInDirectSeats: 0,
      recoveredByDynamicSwapSeats: 0,
      directStandbyMatchedSeats: 0,
      duplicateScansBlocked: 0,
    },
  };
}

/**
 * Creates the default live, populated festival state ready for immediate multi-user or solo testing:
 * - All 14 venues start LIVE (with realistic queues on continuous-flow stops).
 * - Full discrete session timetables across 16:00 – 03:00 for all 5 BATCH_SESSION venues.
 * - Realistic AMBIENT_SIMULATED crews pre-populate peak Video Booth & VR Arena slots so both
 *   direct bookings (on open slots) and 1-hop / 2-hop dynamic swap chains work out of the box.
 */
export function createDefaultLiveFestivalState(
  nowMs = Date.now(),
  options?: {
    preserveIssuedPassCodes?: string[];
    preserveVersion?: number;
    forceAnchorMinutes?: number;
  },
): FestivalStateSnapshot {
  const clock = createDefaultFestivalClock(
    nowMs,
    options?.forceAnchorMinutes,
  );
  const effectiveClockMin = computeEffectiveFestivalMinutes(clock, nowMs);
  const effectiveClockHHMM = formatFestivalMinutes(effectiveClockMin);

  const venues = createHybridCatalogVenues(nowMs, true);
  const sessions = generateTimetableSessions(venues, effectiveClockMin);
  const effectiveLineup = computeEffectiveLineup({});

  const issuedPassCodes: string[] = [
    ...(options?.preserveIssuedPassCodes ?? []),
  ];
  const issuedJoinCodes: string[] = [
    'NIB-S1',
    'NIB-P2',
    'NIB-F3',
    'NIB-E4',
    'NIB-E5',
    'NIB-W5',
    'NIB-V0',
    'NIB-V1',
    'NIB-V2',
  ];

  const crews: Record<string, CrewProfile> = {
    crew_sunset_west: {
      id: 'crew_sunset_west',
      joinCode: 'NIB-S1',
      name: 'Grupul Sunset',
      groupSize: 4,
      originAnchorId: 'ENTRY_QR',
      boundOriginSetId: null,
      manualAvailableFromMin: 1140, // 19:00
      mustSeeSetIds: ['travis-wave'],
      targetNextSetId: 'travis-wave',
      bufferMinutes: 15,
      flexibility: 'STRICT',
      chainedFlowVenueIds: [],
      controlMode: 'AMBIENT_SIMULATED',
      lastHeartbeatMs: nowMs,
      geminiInteractionId: null,
    },
    crew_plaza_flex: {
      id: 'crew_plaza_flex',
      joinCode: 'NIB-P2',
      name: 'Grupul Plaza',
      groupSize: 4,
      originAnchorId: 'PLAZA_CENTRAL',
      boundOriginSetId: null,
      manualAvailableFromMin: 1145, // 19:05 free at Plaza Central
      mustSeeSetIds: ['luna-noir'], // 21:00 Pulse Stage -> loves moving 19:50 -> 19:20!
      targetNextSetId: 'luna-noir',
      bufferMinutes: 15,
      flexibility: 'EARLIER_PREFERRED',
      chainedFlowVenueIds: [],
      controlMode: 'AMBIENT_SIMULATED',
      lastHeartbeatMs: nowMs,
      geminiInteractionId: null,
    },
    crew_faleza_strict: {
      id: 'crew_faleza_strict',
      joinCode: 'NIB-F3',
      name: 'Grupul Faleză',
      groupSize: 4,
      originAnchorId: 'ENTRY_QR',
      boundOriginSetId: null,
      manualAvailableFromMin: 1170, // 19:30
      mustSeeSetIds: ['luna-noir'],
      targetNextSetId: 'luna-noir',
      bufferMinutes: 15,
      flexibility: 'STRICT',
      chainedFlowVenueIds: [],
      controlMode: 'AMBIENT_SIMULATED',
      lastHeartbeatMs: nowMs,
      geminiInteractionId: null,
    },
    crew_east_early: {
      id: 'crew_east_early',
      joinCode: 'NIB-E4',
      name: 'Grupul Neon',
      groupSize: 4,
      originAnchorId: 'PLAZA_CENTRAL',
      boundOriginSetId: null,
      manualAvailableFromMin: 1140,
      mustSeeSetIds: ['travis-wave'],
      targetNextSetId: 'travis-wave',
      bufferMinutes: 15,
      flexibility: 'STRICT',
      chainedFlowVenueIds: [],
      controlMode: 'AMBIENT_SIMULATED',
      lastHeartbeatMs: nowMs,
      geminiInteractionId: null,
    },
    crew_east_mid: {
      id: 'crew_east_mid',
      joinCode: 'NIB-E5',
      name: 'Grupul Val',
      groupSize: 4,
      originAnchorId: 'PLAZA_CENTRAL',
      boundOriginSetId: null,
      manualAvailableFromMin: 1155,
      mustSeeSetIds: ['travis-wave'],
      targetNextSetId: 'travis-wave',
      bufferMinutes: 15,
      flexibility: 'STRICT',
      chainedFlowVenueIds: [],
      controlMode: 'AMBIENT_SIMULATED',
      lastHeartbeatMs: nowMs,
      geminiInteractionId: null,
    },
    crew_mid_slot: {
      id: 'crew_mid_slot',
      joinCode: 'NIB-W5',
      name: 'Grupul Aurora',
      groupSize: 4,
      originAnchorId: 'PLAZA_CENTRAL',
      boundOriginSetId: null,
      manualAvailableFromMin: 1155,
      mustSeeSetIds: ['luna-noir'],
      targetNextSetId: 'luna-noir',
      bufferMinutes: 15,
      flexibility: 'STRICT',
      chainedFlowVenueIds: [],
      controlMode: 'AMBIENT_SIMULATED',
      lastHeartbeatMs: nowMs,
      geminiInteractionId: null,
    },
    // 2-hop augmenting chain crews on VR Laser Arena (19:20, 19:40, 20:00)
    crew_vr_early: {
      id: 'crew_vr_early',
      joinCode: 'NIB-V0',
      name: 'Grupul Orbit',
      groupSize: 6,
      originAnchorId: 'PLAZA_CENTRAL',
      boundOriginSetId: null,
      manualAvailableFromMin: 1145,
      mustSeeSetIds: ['luna-noir'],
      targetNextSetId: 'luna-noir',
      bufferMinutes: 15,
      flexibility: 'STRICT',
      chainedFlowVenueIds: [],
      controlMode: 'AMBIENT_SIMULATED',
      lastHeartbeatMs: nowMs,
      geminiInteractionId: null,
    },
    crew_vr_hop1: {
      id: 'crew_vr_hop1',
      joinCode: 'NIB-V1',
      name: 'Grupul Cyber',
      groupSize: 6,
      originAnchorId: 'PLAZA_CENTRAL',
      boundOriginSetId: null,
      manualAvailableFromMin: 1145, // Free at 19:05 -> can move 19:40 -> 19:20
      mustSeeSetIds: ['luna-noir'],
      targetNextSetId: 'luna-noir',
      bufferMinutes: 15,
      flexibility: 'EARLIER_PREFERRED',
      chainedFlowVenueIds: [],
      controlMode: 'AMBIENT_SIMULATED',
      lastHeartbeatMs: nowMs,
      geminiInteractionId: null,
    },
    crew_vr_hop2: {
      id: 'crew_vr_hop2',
      joinCode: 'NIB-V2',
      name: 'Grupul Pulse',
      groupSize: 6,
      originAnchorId: 'Side Stage',
      boundOriginSetId: null,
      manualAvailableFromMin: 1165, // Busy until 19:25 -> CANNOT make 19:20 (cutoff 19:17), CAN move 20:00 -> 19:40!
      mustSeeSetIds: ['azteca-ro'],
      targetNextSetId: 'azteca-ro',
      bufferMinutes: 15,
      flexibility: 'EARLIER_PREFERRED',
      chainedFlowVenueIds: [],
      controlMode: 'AMBIENT_SIMULATED',
      lastHeartbeatMs: nowMs,
      geminiInteractionId: null,
    },
  };

  const bookings: Record<string, BookingPass> = {};
  const venueById = new Map(venues.map((v) => [v.id, v]));

  const seedBooking = (
    id: string,
    venueId: string,
    startMin: number,
    crewId: string,
    partySize: number,
  ) => {
    const sessId = buildSessionId(venueId, startMin);
    const sess = sessions[sessId];
    const venue = venueById.get(venueId);
    if (!sess || !venue) return;
    if (sess.status !== 'OPEN' || effectiveClockMin > sess.checkInCutoffMin) return;

    const passCode = mintUniqueBookingPassCode(
      venue.passPrefix,
      issuedPassCodes,
    );
    bookings[id] = {
      id,
      passCode,
      sessionId: sess.id,
      venueId: venue.id,
      venueName: venue.name,
      crewId,
      partySize,
      status: 'CONFIRMED',
      source: 'SEEDED',
      createdAtMin: effectiveClockMin,
      createdAtMs: nowMs,
      escrowLockId: null,
      scheduleWarningRo: null,
      replacedByPassCode: null,
    };
  };

  // Seed prime-time Video Booth West & East (19:20, 19:35, 19:50)
  seedBooking('bk_seed_west_1920', 'music-video-booth-west', 1160, 'crew_sunset_west', 4);
  seedBooking('bk_seed_east_1920', 'music-video-booth-east', 1160, 'crew_east_early', 4);
  seedBooking('bk_seed_west_1935', 'music-video-booth-west', 1175, 'crew_mid_slot', 4);
  seedBooking('bk_seed_east_1935', 'music-video-booth-east', 1175, 'crew_east_mid', 4);
  seedBooking('bk_seed_east_1950', 'music-video-booth-east', 1190, 'crew_plaza_flex', 4);
  seedBooking('bk_seed_west_1950', 'music-video-booth-west', 1190, 'crew_faleza_strict', 4);

  // Seed VR Laser Arena 2-hop chain slots (19:20 held by Orbit, 19:40 held by Cyber, 20:00 held by Pulse)
  seedBooking('bk_seed_vr_1920', 'vr-laser-arena', 1160, 'crew_vr_early', 6);
  seedBooking('bk_seed_vr_1940', 'vr-laser-arena', 1180, 'crew_vr_hop1', 6);
  seedBooking('bk_seed_vr_2000', 'vr-laser-arena', 1200, 'crew_vr_hop2', 6);

  // If booting late in WALL_CLOCK evening mode (e.g. 20:30–02:00 Bucharest time) after 19:20..20:00 passed,
  // dynamically seed the next 3 upcoming Video Booth & VR windows relative to effectiveClockMin so live state is never empty!
  if (Object.keys(bookings).length === 0) {
    const upcomingWest = Object.values(sessions)
      .filter(
        (s) =>
          s.venueId === 'music-video-booth-west' &&
          s.status === 'OPEN' &&
          s.checkInCutoffMin >= effectiveClockMin + 8,
      )
      .sort((a, b) => a.startMin - b.startMin);
    const upcomingVr = Object.values(sessions)
      .filter(
        (s) =>
          s.venueId === 'vr-laser-arena' &&
          s.status === 'OPEN' &&
          s.checkInCutoffMin >= effectiveClockMin + 8,
      )
      .sort((a, b) => a.startMin - b.startMin);

    const lateTargetSet =
      effectiveLineup.find((s) => s.startMinutes >= effectiveClockMin + 75) ??
      effectiveLineup[effectiveLineup.length - 1];

    for (const c of Object.values(crews)) {
      c.manualAvailableFromMin = effectiveClockMin;
      c.mustSeeSetIds = lateTargetSet ? [lateTargetSet.id] : [];
      c.targetNextSetId = lateTargetSet?.id ?? null;
    }

    if (upcomingWest.length >= 3) {
      const [s0, s1, s2] = upcomingWest;
      seedBooking('bk_seed_west_dyn0', 'music-video-booth-west', s0.startMin, 'crew_sunset_west', 4);
      seedBooking('bk_seed_east_dyn0', 'music-video-booth-east', s0.startMin, 'crew_east_early', 4);
      seedBooking('bk_seed_west_dyn1', 'music-video-booth-west', s1.startMin, 'crew_mid_slot', 4);
      seedBooking('bk_seed_east_dyn1', 'music-video-booth-east', s1.startMin, 'crew_east_mid', 4);
      seedBooking('bk_seed_east_dyn2', 'music-video-booth-east', s2.startMin, 'crew_plaza_flex', 4);
      seedBooking('bk_seed_west_dyn2', 'music-video-booth-west', s2.startMin, 'crew_faleza_strict', 4);
    }
    if (upcomingVr.length >= 3) {
      const [v0, v1, v2] = upcomingVr;
      crews.crew_vr_hop2.manualAvailableFromMin = v0.startMin + 5;
      seedBooking('bk_seed_vr_dyn0', 'vr-laser-arena', v0.startMin, 'crew_vr_early', 6);
      seedBooking('bk_seed_vr_dyn1', 'vr-laser-arena', v1.startMin, 'crew_vr_hop1', 6);
      seedBooking('bk_seed_vr_dyn2', 'vr-laser-arena', v2.startMin, 'crew_vr_hop2', 6);
    }
  }

  const kpiSummary = computeFestivalKpiSummary({
    sessions,
    bookings,
    checkIns: {},
    duplicateScansBlockedCount: 0,
  });

  return {
    version: options?.preserveVersion ?? 1,
    serverNowMs: nowMs,
    effectiveClockMin,
    effectiveClockHHMM,
    clock,
    opsConfig: {
      ambientAutoResponse: true,
    },
    stageOverrides: {},
    effectiveLineup,
    venues,
    sessions,
    crews,
    bookings,
    flowPasses: {},
    standbyRequests: {},
    swapEscrows: {},
    checkIns: {},
    issuedPassCodes,
    issuedJoinCodes,
    declinedChainSignatures: [],
    duplicateScansBlockedCount: 0,
    solverTraces: [],
    kpiSummary,
  };
}
