import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  getWalkMinutesBetweenCoords,
  getZoneAnchor,
  STAGE_ANCHORS,
} from '../../data/mockVenues.js';
import type { FestivalStateSnapshot } from '../domain/types.js';
import {
  clearAllInMemoryRepositoryCooldowns,
  type FestivalRepository,
} from '../repository/festivalRepository.js';
import {
  computeFlowStopTiming,
  resolveCrewFlowWindow,
} from '../solver/feasibility.js';
import {
  AGENT_TOOL_DECLARATIONS,
  computeCrewScheduleDigest,
  ensureCrewExists,
  executeAgentTool,
  getSetTemporalStatus,
  isMeaningfulArtistToken,
  matchArtistSet,
  matchEquivalenceGroup,
  matchFlowVenuesOrCategory,
  normalizeText,
  type AgentUiDirectives,
  type ExecutedToolRecord,
} from './agentTools.js';

export const GEMINI_MODEL_ID = 'gemini-4-hydrogen';
export const GEMINI_LIVE_MODELS = [
  GEMINI_MODEL_ID,
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
] as const;
export type GeminiLiveModelId = (typeof GEMINI_LIVE_MODELS)[number];

export const GEMINI_GENERATION_CONFIG = {
  thinking_level: 'high',
} as const;

export function getGeminiGenerationConfigForModel(
  _modelId: string,
): { thinking_level: 'high' } {
  return { thinking_level: 'high' };
}

function getLiveRequestOptions(
  turnStartedWallMs: number,
): GeminiInteractionRequestOptions {
  const isVercelServerless = Boolean(process.env.VERCEL);
  const timeoutMs = isVercelServerless
    ? Math.max(8_000, Math.min(42_000, 54_000 - (Date.now() - turnStartedWallMs)))
    : 45_000;
  return {
    maxRetries: 0,
    retries: { strategy: 'none' },
    timeout_ms: timeoutMs,
  };
}
const MAX_TOOL_ROUNDS = 5;

const modelCooldownUntilMs = new Map<string, number>();

export function resetGeminiModelCooldownsForTests(): void {
  modelCooldownUntilMs.clear();
  clearAllInMemoryRepositoryCooldowns();
}

export function clearInProcessModelCooldownsOnlyForTests(): void {
  modelCooldownUntilMs.clear();
}

export interface AgentTranscriptTurn {
  role: 'user' | 'assistant';
  text: string;
}

export function sanitizeTranscriptTurns(raw: unknown): AgentTranscriptTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: AgentTranscriptTurn[] = [];
  for (const item of raw.slice(-8)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { role?: unknown; text?: unknown };
    if (rec.role !== 'user' && rec.role !== 'assistant') continue;
    if (typeof rec.text !== 'string') continue;
    const text = rec.text.trim().slice(0, 600);
    if (!text) continue;
    out.push({ role: rec.role, text });
  }
  return out.slice(-6);
}

export function classifyUpstreamGeminiError(err: unknown): {
  failoverEligible: boolean;
  dailyQuotaExhausted: boolean;
  retryCooldownMs: number;
} {
  const errObj =
    typeof err === 'object' && err !== null
      ? (err as Record<string, unknown>)
      : null;
  const status = errObj ? (errObj.status ?? errObj.statusCode) : undefined;
  const name = typeof errObj?.name === 'string' ? errObj.name : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const body = typeof errObj?.body === 'string' ? errObj.body : '';
  const nestedError =
    errObj?.error && typeof errObj.error === 'object'
      ? JSON.stringify(errObj.error)
      : '';
  const combined = [name, msg, body, nestedError].filter(Boolean).join(' ');

  if (name === 'APIUserAbortError' || name === 'RequestAbortedError') {
    return {
      failoverEligible: false,
      dailyQuotaExhausted: false,
      retryCooldownMs: 0,
    };
  }

  const isClientArgumentOrAuthError =
    status === 400 || status === 401 || status === 403 || status === 404;

  const isQuotaOrUnavailable =
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    name === 'RateLimitError' ||
    name === 'InternalServerError' ||
    name === 'APIConnectionTimeoutError' ||
    name === 'APIConnectionError' ||
    name === 'RequestTimeoutError' ||
    name === 'ConnectionError' ||
    (!isClientArgumentOrAuthError &&
      /\b(429|500|502|503|504|rate limit|quota|too_many_requests|resource_exhausted|overloaded|unavailable|timed out|timeout)\b/i.test(
        combined,
      ));

  const retryHint =
    /retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i.exec(combined);
  const hintedHours = retryHint?.[1] ? Number(retryHint[1]) : 0;
  const hintedMinutes = retryHint?.[2] ? Number(retryHint[2]) : 0;
  const hintedSeconds = retryHint?.[3] ? Number(retryHint[3]) : 0;
  const hintedTotalMs =
    (hintedHours * 3600 + hintedMinutes * 60 + hintedSeconds) * 1000;

  const daily =
    /\b(requests per day|per day|perday|daily|GenerateRequestsPerDay)\b/i.test(
      combined,
    ) || hintedHours >= 1;

  let retryCooldownMs = 0;
  if (isQuotaOrUnavailable) {
    if (daily) {
      retryCooldownMs =
        hintedTotalMs > 0
          ? Math.min(60 * 60_000, Math.max(15 * 60_000, Math.ceil(hintedTotalMs)))
          : 15 * 60_000;
    } else if (hintedTotalMs > 0) {
      retryCooldownMs = Math.min(
        5 * 60_000,
        Math.max(15_000, Math.ceil(hintedTotalMs)),
      );
    } else {
      retryCooldownMs = 25_000;
    }
  }

  return {
    failoverEligible: isQuotaOrUnavailable,
    dailyQuotaExhausted: isQuotaOrUnavailable && daily,
    retryCooldownMs,
  };
}

export function recordModelCooldown(
  modelId: string,
  retryCooldownMs: number,
  repository?: FestivalRepository,
): void {
  const untilMs = Date.now() + Math.max(5_000, retryCooldownMs);
  modelCooldownUntilMs.set(modelId, untilMs);
  if (repository?.setModelCooldown) {
    void repository.setModelCooldown(modelId, untilMs).catch(() => {
      // Non-blocking cooldown persistence
    });
  }
}

export async function hydrateModelCooldownsFromRepository(
  repository?: FestivalRepository,
): Promise<void> {
  if (!repository?.getModelCooldowns) return;
  try {
    const persisted = await repository.getModelCooldowns();
    const now = Date.now();
    for (const [modelId, untilMs] of Object.entries(persisted)) {
      if (typeof untilMs === 'number' && untilMs > now) {
        const current = modelCooldownUntilMs.get(modelId) ?? 0;
        if (untilMs > current) {
          modelCooldownUntilMs.set(modelId, untilMs);
        }
      }
    }
  } catch {
    // Best-effort non-blocking cache read
  }
}

export function orderCandidateModelsByCooldown(
  models: readonly string[],
): string[] {
  const now = Date.now();
  const ready: string[] = [];
  const cooling: Array<{ model: string; until: number }> = [];
  for (const m of models) {
    const until = modelCooldownUntilMs.get(m) ?? 0;
    if (until > now) {
      cooling.push({ model: m, until });
    } else {
      ready.push(m);
    }
  }
  cooling.sort((a, b) => a.until - b.until);
  return [...ready, ...cooling.map((c) => c.model)];
}

export function isEnglishPrompt(message: string): boolean {
  const norm = normalizeText(message);
  if (!norm) return false;
  const hasRoMarkers =
    /\b(suntem|sunt|vrem|vreau|pana|inainte|dupa|intre|pentru|fara|doar|la|cu|pe|din|spre|sau|scena|scene|persoane|pers|prieteni|ins|insi|oameni|manca\w*|manan\w*|foame|masa|toalet\w*|roata|cabina|rezerv\w*|anuleaz\w*|anulare|schimb\w*|recomanda\w*|acceptam|refuz\w*|bilet\w*|coada|unde|cand|cat|care|ce|putem|impreuna|acum|salut|merge\w*|merg|stam|oferta|locul|locuri|traseu\w*|program\w*|concertele|concertul|ora|ore|asteptare|bautur\w*)\b/.test(
      norm,
    );
  if (hasRoMarkers) return false;
  return /\b(we|are|i|my|me|us|our|friends|people|group|party|want|would|book|booking|bookings|cancel|before|after|between|minutes|food|eat|eating|hungry|toilet|restroom|drinks|please|where|when|what|which|how|can|decline|refuse|keep|route|queue|standby|concerts|recommend)\b/.test(
    norm,
  );
}

function redactSecretText(raw: string, secret: string | null): string {
  if (!secret || secret.length < 8) return raw;
  return raw.split(secret).join('[REDACTED_KEY]');
}

function getToolCausalPriority(toolName: string): number {
  switch (toolName) {
    case 'update_crew_plan':
      return 0;
    case 'manage_active_passes':
      return 1;
    case 'get_festival_context':
    case 'evaluate_itinerary_and_slots':
      return 2;
    case 'respond_to_swap_offer':
    case 'book_session_or_join_standby':
    case 'create_queue_route':
      return 3;
    case 'focus_map_route':
      return 4;
    default:
      return 3;
  }
}

const SYSTEM_INSTRUCTION = `Ești asistentul personal SetRoute pentru festivalul NIBIRU (16:00 – 03:00).
Misiunea ta: fanul îți spune simplu câți sunt și ce ar vrea să facă, iar tu gândești inteligent tot programul serii, te ocupi de TOT în spate prin tool-uri și îi livrezi direct rezultatul clar și prietenos!

CONTEXT PRE-ÎNCĂRCAT:
În fiecare mesaj primești deja în [CONTEXT LIVE NIBIRU] ora exactă, profilul grupului, concertele salvate, ferestrele libere dintre concerte (cu bugetul real în minute și mersul între scene), toate concertele live/viitoare (cu scenă, interval HH:MM–HH:MM, gen, HEADLINER și întârzieri) și toate cele 14 locații din festival (cu timp de mers, capacitate, coadă și ședere). NU irosi o rundă apelând get_festival_context decât dacă ai nevoie expres de orarul detaliat pe sesiuni al unei locații (includeTimetableForVenueId).

Reguli stricte de experiență (UX fără confuzie):
1. NU explica niciodată matematica internă, grafuri, hop-uri, scoruri de utilitate, bin-packing sau nume tehnice de funcții. Vorbește cald, natural, concis și la obiect.
2. Nu inventa NICIODATĂ artiști, scene, ore, timpi de mers, cozi sau locuri libere: folosește exclusiv datele din [CONTEXT LIVE NIBIRU] și tool-urile (update_crew_plan, evaluate_itinerary_and_slots, book_session_or_join_standby, create_queue_route, manage_active_passes, respond_to_swap_offer, focus_map_route).
3. RECOMANDĂRI DE CONCERTE & PLANURI CU MAI MULTE PAUZE (ex: "suntem 3 inși, recomandă-mi 3 concerte și vrem să mâncăm de 2 ori între ele"):
   - Alege concerte UPCOMING care NU se suprapun și care lasă pauze suficiente între ele (ține cont de mersul între scene + buffer + timpul de masă/activitate).
   - Apelează ÎNTOTDEAUNA update_crew_plan cu groupSize și mustSeeArtistQueries ca să salvezi efectiv concertele recomandate în programul grupului și să primești ferestrele exacte (freeWindows și overlapWarnings). Dacă apare vreun overlapWarning, înlocuiește concertul suprapus!
   - Menționează CLAR pentru FIECARE concert recomandat: numele artistului, SCENA (Main Stage, Side Stage sau Pulse Stage) și intervalul orar (HH:MM–HH:MM).
   - ATENȚIE la create_queue_route: grupul are un singur tichet activ de coadă virtuală pentru pauza curentă/următoare (dacă apelezi create_queue_route de două ori în aceeași tură, al doilea îl înlocuiește pe primul!). Când fanul cere 2 opriri de mâncare în 2 pauze diferite dintre 3 concerte, recomandă nominal câte un local concret potrivit pentru fiecare pauză (ex: Taco Cartel în prima pauză și Smash Burger Lab sau Tokyo Street Ramen în a doua pauză, verificând că încap în freeWindows) și apelează create_queue_route o singură dată (pentru prima pauză apropiată).
4. REZERVĂRI, COZI, OFERTE & ANULĂRI:
   - Când utilizatorul își spune planul curent (câți sunt, la ce scenă stau și până la ce oră/artist, ce activitate sau mâncare/WC vor și la ce concert merg după): apelează update_crew_plan urmat de book_session_or_join_standby (pentru Video Booth, VR Laser Arena, Giant Wheel, Custom Sneaker Bar) și/sau create_queue_route (pentru mâncare, bar, toaletă, merch). Ambele focalizează automat harta 3D — nu apela focus_map_route după ele.
   - Dacă grupul depășește capacitatea maximă a unei cabine (ex: 5 persoane la Video Booth de max 4), apelează update_crew_plan și book_session_or_join_standby, apoi explică-le că grupul rămâne împreună și recomandă-le o experiență unde încap toți (VR Laser Arena max 6 sau Nibiru Giant Wheel max 12).
   - Dacă există o ofertă în așteptare (ofertePending != 0) și fanul confirmă ("Accept", "Acceptăm", "Da", "Ok", "Yes") sau refuză ("Refuz", "Nu", "Decline", "No"), apelează respond_to_swap_offer.
   - Dacă fanul cere anularea unei rezervări, ieșirea din așteptare, anularea traseului de coadă sau schimbarea/rerutarea unei opriri aglomerate, apelează manage_active_passes (iar pentru scoaterea unui concert apelează update_crew_plan cu removeMustSeeArtistQueries).
5. ÎNTREBĂRI DE FOLLOW-UP & CONTEXT CONVERSAȚIONAL (ex: "și concertele unde sunt?", "la ce oră cântă?", "cât facem până acolo?"):
   - Răspunde direct, complet și precis folosind concerteSelectate, LINEUP LIVE & VIITOR și eventualul [ISTORIC CONVERSAȚIE RECENTĂ] (indicând scena exactă, ora HH:MM–HH:MM și detalii utile pentru fiecare concert din planul lor), fără să le suprascrii sau să le anulezi biletele existente!
6. LIMBA RĂSPUNSULUI (STRICT): Dacă mesajul fanului este în engleză, răspunde EXCLUSIV în engleză naturală. Dacă mesajul este în română, răspunde în română.`;

export function isLiveGeminiNetworkAllowed(): boolean {
  if (typeof process !== 'undefined' && process.env?.VITEST) {
    return process.env.RUN_LIVE_GEMINI_E2E === '1';
  }
  return true;
}

/**
 * Resolves GEMINI_API_KEY from process.env, and in local Node dev also inspects .env.local
 * dynamically so pasting the key into .env.local activates Gemini 4 Hydrogen immediately without restart.
 */
export function resolveGeminiApiKey(): string | null {
  const fromEnv = process.env.GEMINI_API_KEY?.trim();
  if (fromEnv && fromEnv.length > 10) {
    return fromEnv;
  }

  try {
    if (typeof process !== 'undefined' && process.versions?.node) {
      const envLocalPath = path.resolve(process.cwd(), '.env.local');
      if (fs.existsSync(envLocalPath)) {
        const raw = fs.readFileSync(envLocalPath, 'utf8');
        for (const line of raw.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const match = /^(?:export\s+)?GEMINI_API_KEY\s*=\s*(.+)$/.exec(
            trimmed,
          );
          if (match) {
            const val = match[1].trim().replace(/^['"]|['"]$/g, '');
            if (val.length > 10) return val;
          }
        }
      }
    }
  } catch {
    // Ignore filesystem check errors in restricted runtimes
  }

  return null;
}

export interface AgentTurnResponse {
  replyText: string;
  interactionId: string | null;
  toolCallsExecuted: ExecutedToolRecord[];
  uiDirectives: AgentUiDirectives;
  snapshot: FestivalStateSnapshot;
  fallbackUsed: boolean;
  modelUsed: string;
}

export function buildCompactContextHeader(
  state: FestivalStateSnapshot,
  crewId: string,
): string {
  const crew = state.crews[crewId];
  const groupSize = crew?.groupSize ?? 2;
  const pendingOffers = Object.values(state.swapEscrows).filter(
    (e) => e.status === 'PENDING' && e.hops.some((h) => h.crewId === crewId),
  );
  const activeBookings = Object.values(state.bookings).filter(
    (b) =>
      b.crewId === crewId &&
      (b.status === 'CONFIRMED' || b.status === 'CHECKED_IN'),
  );
  const activeFlowPasses = Object.values(state.flowPasses).filter(
    (fp) => fp.crewId === crewId && fp.status === 'ACTIVE',
  );
  const activeStandby = Object.values(state.standbyRequests).filter(
    (r) =>
      r.crewId === crewId &&
      (r.status === 'WAITING' || r.status === 'OFFER_PENDING'),
  );
  const boundSet = crew?.boundOriginSetId
    ? state.effectiveLineup.find((s) => s.id === crew.boundOriginSetId) ?? null
    : null;

  const scheduleDigest = crew ? computeCrewScheduleDigest(state, crew) : null;
  const flowWindow = crew
    ? resolveCrewFlowWindow({
        crew,
        effectiveClockMin: state.effectiveClockMin,
        effectiveLineup: state.effectiveLineup,
      })
    : null;
  const originCoords =
    flowWindow?.originCoords ??
    getZoneAnchor(crew?.originAnchorId ?? 'ENTRY_QR').coords;
  const originLabel =
    flowWindow?.originLabel ?? crew?.originAnchorId ?? 'ENTRY_QR';

  const savedConcerts =
    scheduleDigest && scheduleDigest.selectedConcerts.length > 0
      ? scheduleDigest.selectedConcerts
          .map(
            (s) =>
              `${s.artistName} [id=${s.id}] (${s.startHHMM}-${s.endHHMM} @ ${s.stage}, ${s.genre}${s.isHeadliner ? ', HEADLINER' : ''}${s.temporalStatus === 'ENDED' ? ', INCHEIAT' : s.temporalStatus === 'LIVE_NOW' ? ', LIVE_ACUM' : ''})`,
          )
          .join('; ')
      : '0';

  const windowsSummary =
    scheduleDigest && scheduleDigest.freeWindows.length > 0
      ? scheduleDigest.freeWindows
          .map(
            (w) =>
              `F${w.windowIndex}[${w.fromLabel} ${w.fromHHMM} -> ${w.toArtist} ${w.toConcertStartHHMM}@${w.toStage}: bugetUtil=${w.usableBudgetMinutes}m, mersScena=${w.directStageWalkMinutes}m, disponibilOprire=${w.detourMinutesAfterDirectWalk}m]`,
          )
          .join('; ')
      : 'liber (fara concert tinta selectat inca)';

  const allWarnings = [
    ...(scheduleDigest?.overlapWarnings ?? []),
    ...(scheduleDigest?.pastOrStartedWarnings ?? []),
  ];

  const liveAndUpcomingLineup = state.effectiveLineup
    .filter((s) => s.endMinutes > state.effectiveClockMin)
    .map((s) => {
      const st = getSetTemporalStatus(s, state.effectiveClockMin);
      const flags: string[] = [s.genre];
      if (s.isHeadliner) flags.push('HEADLINER');
      if (st === 'LIVE_NOW') flags.push('LIVE_ACUM');
      if (s.appliedDelayMinutes !== 0) {
        flags.push(
          `delay=${s.appliedDelayMinutes > 0 ? '+' : ''}${s.appliedDelayMinutes}m`,
        );
      }
      if (s.overrideNoteRo) flags.push(s.overrideNoteRo);
      return `${s.artistName} [id=${s.id}] (${s.startHHMM}-${s.endHHMM} @ ${s.stage} | ${flags.join(', ')})`;
    })
    .join(' ; ');

  const venuesDigest = state.venues
    .map((v) => {
      const walkMin = getWalkMinutesBetweenCoords(originCoords, v.coords);
      if (v.serviceMode === 'PARALLEL_STATIONS') {
        const stayMin = computeFlowStopTiming(v, groupSize).totalStayMinutes;
        return `${v.name} [id=${v.id}, cat=${v.category}${!v.isLive ? ', INCHIS' : ''}] (mers=${walkMin}m, statii=${v.activeStations}, coada=${v.physicalQueue + v.virtualQueue}, sedere~${stayMin}m)`;
      }
      return `${v.name} [id=${v.id}, grup=${v.equivalenceGroup ?? v.category}${!v.isLive ? ', INCHIS' : ''}] (mers=${walkMin}m, capMax=${v.batchCapacity}pers, durata=${v.serviceMinutes}m)`;
    })
    .join(' ; ');

  const mainCoords = STAGE_ANCHORS['Main Stage'].coords;
  const sideCoords = STAGE_ANCHORS['Side Stage'].coords;
  const pulseCoords = STAGE_ANCHORS['Pulse Stage'].coords;
  const plazaCoords = getZoneAnchor('PLAZA_CENTRAL').coords;
  const walkMatrix = `Main<->Side=${getWalkMinutesBetweenCoords(mainCoords, sideCoords)}m, Main<->Pulse=${getWalkMinutesBetweenCoords(mainCoords, pulseCoords)}m, Side<->Pulse=${getWalkMinutesBetweenCoords(sideCoords, pulseCoords)}m, Plaza<->Main=${getWalkMinutesBetweenCoords(plazaCoords, mainCoords)}m, Plaza<->Side=${getWalkMinutesBetweenCoords(plazaCoords, sideCoords)}m, Plaza<->Pulse=${getWalkMinutesBetweenCoords(plazaCoords, pulseCoords)}m`;

  const crewHeader = [
    `ora=${state.effectiveClockHHMM}`,
    `crew=${crew?.name ?? crewId} (${groupSize} pers., zona=${crew?.originAnchorId ?? 'ENTRY_QR'}, buffer=${crew?.bufferMinutes ?? 15}m)`,
    `stamPanaLa=${boundSet ? `${boundSet.artistName} (${boundSet.endHHMM} @ ${boundSet.stage})` : '-'}`,
    `concerteSelectate=${savedConcerts}`,
    `ferestreLibere=${windowsSummary}`,
    `avertismente=${allWarnings.join(' | ') || '0'}`,
    `rezervari=${activeBookings.map((b) => `${b.venueName} ${state.sessions[b.sessionId]?.startHHMM ?? ''}-${state.sessions[b.sessionId]?.endHHMM ?? ''} (${b.passCode})`).join(', ') || '0'}`,
    `traseuCoada=${activeFlowPasses.map((fp) => `${fp.stops.map((st) => st.venueName).join('->')} (${fp.passCode})`).join(', ') || '0'}`,
    `asteptare=${activeStandby.map((s) => `${s.equivalenceGroup}(${s.id})`).join(', ') || '0'}`,
    `ofertePending=${
      pendingOffers
        .map((o) => {
          const hop = o.hops.find((h) => h.crewId === crewId);
          return hop
            ? `${o.id}(${hop.toVenueName} ${hop.toSessionStartHHMM}-${hop.toSessionEndHHMM})`
            : o.id;
        })
        .join(', ') || '0'
    }`,
  ].join(' | ');

  return [
    `[CONTEXT LIVE NIBIRU: ${crewHeader}]`,
    `[MERS INTRE SCENE: ${walkMatrix}]`,
    `[LINEUP LIVE & VIITOR: ${liveAndUpcomingLineup}]`,
    `[LOCATII FESTIVAL (mers din ${originLabel}): ${venuesDigest}]`,
  ].join('\n');
}

function formatTranscriptFallbackBlock(
  recentMessages: readonly AgentTranscriptTurn[] | undefined,
  englishRequested: boolean,
): string {
  if (!recentMessages || recentMessages.length === 0) return '';
  const lines = recentMessages.map((m) => {
    const speaker =
      m.role === 'user'
        ? englishRequested
          ? 'Fan'
          : 'Fan'
        : englishRequested
          ? 'Assistant'
          : 'Asistent';
    return `${speaker}: ${m.text}`;
  });
  return englishRequested
    ? `[RECENT CHAT TRANSCRIPT]\n${lines.join('\n')}`
    : `[ISTORIC CONVERSAȚIE RECENTĂ]\n${lines.join('\n')}`;
}

/**
 * Deterministic natural-language fallback planner (RO & EN):
 * Invokes the exact same verified solver tool functions when GEMINI_API_KEY is not yet set
 * or if an upstream network call fails.
 */
export async function runDeterministicFallbackPlanner(params: {
  repository: FestivalRepository;
  crewId: string;
  message: string;
  nowMs: number;
  recentMessages?: readonly AgentTranscriptTurn[];
}): Promise<AgentTurnResponse> {
  const { repository, crewId, message, nowMs } = params;
  let state = await ensureCrewExists(repository, crewId, nowMs);
  const norm = normalizeText(message);
  const isEnglish = isEnglishPrompt(message);

  const uiDirectives: AgentUiDirectives = {};
  const toolCallsExecuted: ExecutedToolRecord[] = [];

  const runTool = async (name: string, args: Record<string, unknown>) => {
    const res = await executeAgentTool({
      repository,
      crewId,
      toolName: name,
      args,
      uiDirectives,
      nowMs,
    });
    state = res.snapshot;
    toolCallsExecuted.push({
      name,
      args,
      ok: res.ok,
      summary: res.summary,
    });
    return res;
  };

  // 1. Check direct Accept / Decline intent on an active pending swap offer
  const hasPendingOffer = Object.values(state.swapEscrows).some(
    (e) => e.status === 'PENDING' && e.hops.some((h) => h.crewId === crewId),
  );
  if (hasPendingOffer) {
    const wordCount = norm.split(' ').filter(Boolean).length;
    const explicitAcceptVerb = /\b(accept|accepta|acceptam|confirm|confirmam)\b/.test(
      norm,
    );
    const shortAffirmation =
      /\b(da|sigur|yes|ok|okay)\b/.test(norm) &&
      (wordCount <= 5 ||
        /\b(oferta|loc|locul|schimb|tura|propunere|offer|slot|swap)\b/.test(norm));

    if (
      (explicitAcceptVerb || shortAffirmation) &&
      !/\b(nu|refuz|refuza|decline)\b/.test(norm)
    ) {
      const resp = await runTool('respond_to_swap_offer', {
        decision: 'ACCEPT',
      });
      return {
        replyText: String(
          resp.payload.messageRo ??
            (isEnglish
              ? 'Confirmed! Your updated pass is ready.'
              : 'Gata, am confirmat! Biletul tău actualizat te așteaptă.'),
        ),
        interactionId: state.crews[crewId]?.geminiInteractionId ?? null,
        toolCallsExecuted,
        uiDirectives,
        snapshot: state,
        fallbackUsed: true,
        modelUsed: 'deterministic-solver-fallback',
      };
    }
    if (/\b(refuz|refuza|decline|nu vreau|pastram|keep)\b/.test(norm)) {
      const resp = await runTool('respond_to_swap_offer', {
        decision: 'DECLINE',
      });
      return {
        replyText: String(
          resp.payload.messageRo ??
            (isEnglish
              ? 'No problem — your existing plan stays untouched.'
              : 'Nicio problemă — programul tău actual rămâne neschimbat.'),
        ),
        interactionId: state.crews[crewId]?.geminiInteractionId ?? null,
        toolCallsExecuted,
        uiDirectives,
        snapshot: state,
        fallbackUsed: true,
        modelUsed: 'deterministic-solver-fallback',
      };
    }
  }

  // 2. Parse crew size, buffer, origin stage, stay-until time/artist, and must-see artists
  const updateArgs: Record<string, unknown> = {};

  const sizePatterns = [
    /\bsuntem\s+(\d{1,2})\b/,
    /\b(\d{1,2})\s*(?:persoane|pers|prieteni|oameni|ins|insi)\b/,
    /\bgrup\s+de\s+(\d{1,2})\b/,
    /\b(?:we are|party of|group of)\s+(\d{1,2})\b/,
    /\b(\d{1,2})\s*(?:people|friends)\b/,
  ];
  for (const pat of sizePatterns) {
    const m = pat.exec(norm);
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= 20) {
        updateArgs.groupSize = n;
        break;
      }
    }
  }

  if (updateArgs.groupSize === undefined) {
    const wordNumberMap: ReadonlyArray<[RegExp, number]> = [
      [/\b(?:sunt\s+singur|doar\s+eu|just\s+me|solo)\b/, 1],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:doi|doua|two)\b|\b(?:doi|doua|two)\s+(?:persoane|prieteni|people|friends)\b/, 2],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:trei|three)\b|\b(?:trei|three)\s+(?:persoane|prieteni|people|friends)\b/, 3],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:patru|four)\b|\b(?:patru|four)\s+(?:persoane|prieteni|people|friends)\b/, 4],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:cinci|five)\b|\b(?:cinci|five)\s+(?:persoane|prieteni|people|friends)\b/, 5],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:sase|six)\b|\b(?:sase|six)\s+(?:persoane|prieteni|people|friends)\b/, 6],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:sapte|seven)\b|\b(?:sapte|seven)\s+(?:persoane|prieteni|people|friends)\b/, 7],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:opt|eight)\b|\b(?:opt|eight)\s+(?:persoane|prieteni|people|friends)\b/, 8],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:noua|nine)\b|\b(?:noua|nine)\s+(?:persoane|prieteni|people|friends)\b/, 9],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:zece|ten)\b|\b(?:zece|ten)\s+(?:persoane|prieteni|people|friends)\b/, 10],
      [/\b(?:suntem|grup\s+de|we\s+are|group\s+of)\s+(?:doisprezece|twelve)\b|\b(?:doisprezece|twelve)\s+(?:persoane|prieteni|people|friends)\b/, 12],
    ];
    for (const [rx, count] of wordNumberMap) {
      if (rx.test(norm)) {
        updateArgs.groupSize = count;
        break;
      }
    }
  }

  const bufferPatterns = [
    /(?:cu|macar|minim)\s+(\d{1,2})\s*(?:min|minute)\s+inainte/,
    /(?:buffer|rezerva)\s*(?:de)?\s*(\d{1,2})\s*(?:min|minute|m)?/,
    /(\d{1,2})\s*(?:min|minutes)\s+(?:before|early|buffer)/,
  ];
  for (const pat of bufferPatterns) {
    const m = pat.exec(norm);
    if (m) {
      const b = Number(m[1]);
      if (b >= 5 && b <= 30) {
        updateArgs.bufferMinutes = b;
        break;
      }
    }
  }

  // Origin stage & stay-until time (e.g. "la Side Stage pana la 19:30")
  const stayStageMatch =
    /(?:stam|suntem|plecam de)\s+la\s+(side stage|main stage|pulse stage|plaza|intrare)/i.exec(
      norm,
    );
  if (stayStageMatch) {
    updateArgs.originZoneQuery = stayStageMatch[1];
  } else {
    const firstStage = /(side stage|main stage|pulse stage)/.exec(norm);
    if (firstStage && norm.indexOf(firstStage[1]) < 45) {
      updateArgs.originZoneQuery = firstStage[1];
    }
  }

  const untilTimeMatch = /(?:pana la|until|dupa)\s+(\d{1,2}:\d{2})/.exec(norm);
  if (untilTimeMatch) {
    updateArgs.stayUntilArtistOrTimeQuery = untilTimeMatch[1];
  }

  // Detect any mentioned lineup artists using whole-word token boundaries (avoiding inner-word false positives)
  const mentionedArtistQueries: string[] = [];
  const normWordSet = new Set(norm.split(' ').filter(Boolean));
  for (const set of state.effectiveLineup) {
    const matched = matchArtistSet(set.artistName, [set]);
    const normArtist = normalizeText(set.artistName);
    const artistTokens = normArtist
      .split(' ')
      .filter((t) => isMeaningfulArtistToken(t));
    if (
      norm.includes(normArtist) ||
      artistTokens.some((tok) => normWordSet.has(tok))
    ) {
      if (matched) mentionedArtistQueries.push(matched.artistName);
    }
  }

  // Also check explicit "Main Stage 20:30" / "concertul de la HH:MM" patterns
  const stageTimeMatches = message.matchAll(
    /(Main Stage|Side Stage|Pulse Stage)[^.;,]{0,25}?(\d{1,2}:\d{2})|(\d{1,2}:\d{2})[^.;,]{0,25}?(Main Stage|Side Stage|Pulse Stage)/gi,
  );
  for (const m of stageTimeMatches) {
    const st = m[1] || m[4];
    const tm = m[2] || m[3];
    if (st && tm) {
      const set = matchArtistSet(`${st} ${tm}`, state.effectiveLineup);
      if (set && !mentionedArtistQueries.includes(set.artistName)) {
        // Distinguish stay-until vs target concert
        if (untilTimeMatch && untilTimeMatch[1] === tm) {
          updateArgs.stayUntilArtistOrTimeQuery = set.artistName;
        }
        mentionedArtistQueries.push(set.artistName);
      }
    }
  }

  if (mentionedArtistQueries.length > 0) {
    updateArgs.mustSeeArtistQueries = mentionedArtistQueries;
  } else {
    // Support "3 concerte random / recomandate" in fallback mode
    const randomConcertMatch =
      /\b(\d|unu|doua|trei|patru|two|three|four)\s+concerte?\b/.exec(norm) ||
      (/\b(?:recomanda|recomandate|random|recommend)\b/.test(norm) &&
      /\b(?:concerte?|artisti|artists|sets)\b/.test(norm)
        ? [norm, '3']
        : null);
    if (randomConcertMatch) {
      const token = randomConcertMatch[1];
      const countMap: Record<string, number> = {
        unu: 1,
        doua: 2,
        two: 2,
        trei: 3,
        three: 3,
        patru: 4,
        four: 4,
      };
      const desiredCount = Math.min(
        5,
        Math.max(1, countMap[token] ?? (Number(token) || 3)),
      );
      const upcoming = state.effectiveLineup
        .filter((s) => s.startMinutes > state.effectiveClockMin + 10)
        .sort((a, b) => a.startMinutes - b.startMinutes);
      const chosen: typeof upcoming = [];
      for (const cand of upcoming) {
        const prev = chosen[chosen.length - 1];
        if (!prev || cand.startMinutes >= prev.endMinutes + 45) {
          chosen.push(cand);
          if (chosen.length >= desiredCount) break;
        }
      }
      if (chosen.length < desiredCount) {
        for (const cand of upcoming) {
          if (chosen.some((c) => c.id === cand.id)) continue;
          const overlaps = chosen.some(
            (c) =>
              !(
                cand.endMinutes + 15 <= c.startMinutes ||
                cand.startMinutes >= c.endMinutes + 15
              ),
          );
          if (!overlaps) {
            chosen.push(cand);
            if (chosen.length >= desiredCount) break;
          }
        }
      }
      if (chosen.length > 0) {
        chosen.sort((a, b) => a.startMinutes - b.startMinutes);
        updateArgs.mustSeeArtistQueries = chosen.map((c) => c.artistName);
      }
    }
  }

  if (/\b(mai devreme|earlier|flexibil|deschisi)\b/.test(norm)) {
    updateArgs.flexibility = 'EARLIER_PREFERRED';
  } else if (/\b(strict|fix|nu schimb)\b/.test(norm)) {
    updateArgs.flexibility = 'STRICT';
  }

  // Detect flow categories requested
  const requestedFlows: string[] = [];
  if (
    /\b(burger\w*|taco\w*|ramen|manca\w*|manan\w*|foame|masa|pranz|cina|food|eat\w*|hungry|meal)\b/.test(
      norm,
    )
  ) {
    if (norm.includes('burger')) requestedFlows.push('smash-burger-lab');
    else if (norm.includes('taco')) requestedFlows.push('taco-cartel');
    else if (norm.includes('ramen')) requestedFlows.push('tokyo-street-ramen');
    else requestedFlows.push('food');
  }
  if (/\b(wc|toalet|toilet|baie)\b/.test(norm)) {
    requestedFlows.push('toilet');
  }
  if (/\b(bar|cocktail|drink|bautur|oasis|chill)\b/.test(norm)) {
    requestedFlows.push('drinks');
  }
  if (/\b(merch|drop|tricou|hanorac)\b/.test(norm)) {
    requestedFlows.push('merch');
  }

  if (requestedFlows.length > 0) {
    updateArgs.chainedFlowQueries = requestedFlows;
  }

  if (Object.keys(updateArgs).length > 0) {
    await runTool('update_crew_plan', updateArgs);
  }

  const experienceGroup = matchEquivalenceGroup(norm);
  const replyParts: string[] = [];

  // 2b. Handle explicit cancellation requests in fallback mode
  if (
    /\b(anuleaz\w*|anulare|renunt\w*|scoate\w*|cancel)\b/.test(norm) &&
    /\b(rezervar\w*|traseu\w*|coad\w*|bilet\w*|asteptar\w*|standby|booking|route|pass)\b/.test(
      norm,
    )
  ) {
    const cancelAction = /\b(asteptar\w*|standby)\b/.test(norm)
      ? 'CANCEL_STANDBY'
      : /\b(traseu\w*|coad\w*|route|queue)\b/.test(norm)
        ? 'CANCEL_QUEUE_ROUTE'
        : /\b(toate|tot|all)\b/.test(norm)
          ? 'CANCEL_ALL_PASSES'
          : 'CANCEL_BOOKING';
    const cancelRes = await runTool('manage_active_passes', {
      action: cancelAction,
      ...(experienceGroup ? { venueOrExperienceQuery: experienceGroup } : {}),
    });
    return {
      replyText: cancelRes.summary,
      interactionId: state.crews[crewId]?.geminiInteractionId ?? null,
      toolCallsExecuted,
      uiDirectives,
      snapshot: state,
      fallbackUsed: true,
      modelUsed: 'deterministic-solver-fallback',
    };
  }

  // If we just auto-selected recommended concerts, announce each concert with stage and hours!
  if (
    Array.isArray(updateArgs.mustSeeArtistQueries) &&
    mentionedArtistQueries.length === 0
  ) {
    const crewAfterUpdate = state.crews[crewId]!;
    const pickedSets = crewAfterUpdate.mustSeeSetIds
      .map((id) => state.effectiveLineup.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .sort((a, b) => a.startMinutes - b.startMinutes);
    if (pickedSets.length > 0) {
      const formattedList = pickedSets
        .map((s) => `${s.artistName} (${s.startHHMM}–${s.endHHMM} la ${s.stage})`)
        .join(', ');
      replyParts.push(
        isEnglish
          ? `I saved ${pickedSets.length} concerts with comfortable breaks for your group of ${crewAfterUpdate.groupSize}: ${formattedList}.`
          : `V-am ales și salvat în program ${pickedSets.length} concerte fără suprapuneri pentru grupul de ${crewAfterUpdate.groupSize} persoane: ${formattedList}.`,
      );
    }
  }

  // 3. Handle reservable experience request (Video Booth, VR, Giant Wheel, Sneaker Bar)
  if (experienceGroup) {
    const bookOrStb = await runTool('book_session_or_join_standby', {
      experienceQuery: experienceGroup,
      joinStandbyIfFull: true,
    });

    if (bookOrStb.payload.booked) {
      const bk = bookOrStb.payload.booking as {
        venueName: string;
        passCode: string;
        partySize: number;
      };
      const sess = bookOrStb.payload.session as {
        startHHMM: string;
        endHHMM: string;
      };
      replyParts.push(
        isEnglish
          ? `Booked! You're confirmed at ${bk.venueName} for ${sess.startHHMM}–${sess.endHHMM} (${bk.partySize} people, pass ${bk.passCode}), with time to make your next concert.`
          : `Rezolvat! V-am rezervat la ${bk.venueName} în tura ${sess.startHHMM}–${sess.endHHMM} (${bk.partySize} pers., cod ${bk.passCode}), astfel încât ajungeți liniștiți și la concert.`,
      );
    } else if (bookOrStb.payload.joinedStandby) {
      const crew = state.crews[crewId]!;
      if (bookOrStb.payload.immediateOfferFound) {
        replyParts.push(
          isEnglish
            ? `Great news — a spot fitting your schedule just opened up! Tap Accept on the notification banner above to lock it in.`
            : `Vești bune — am găsit deja o variantă care vă încape în program! Apasă „Acceptă” pe notificarea apărută sus ca să confirmăm locul.`,
        );
      } else {
        replyParts.push(
          isEnglish
            ? `All compatible slots for ${crew.groupSize} people are currently full, so I put your group on priority Standby across equivalent booths. You'll get a quick 1-tap notification the moment a spot opens.`
            : `Turele care vă încap înainte de concert sunt pline momentan, așa că v-am pus automat în așteptare (${crew.groupSize} pers., fără să despărțim grupul). Cum se eliberează un loc potrivit, primești o notificare scurtă cu Acceptă / Refuză.`,
        );
      }
    } else if (bookOrStb.payload.capacityExceeded) {
      const alts = (
        bookOrStb.payload.alternativeLargerExperiences as string[] | undefined
      )?.join(' sau ');
      replyParts.push(
        `${String(bookOrStb.payload.error)}${
          alts
            ? ` Ca să rămâneți toți împreună, vă recomand ${alts}.`
            : ''
        }`,
      );
    } else {
      replyParts.push(
        String(
          bookOrStb.payload.error ??
            'Nu am găsit o tură care să încapă în fereastra actuală fără să riscați concertul.',
        ),
      );
    }
  }

  // 4. Handle continuous-flow queue stops (Food, WC, Drinks, Merch)
  if (requestedFlows.length > 0) {
    const queueRes = await runTool('create_queue_route', {
      stopQueries: requestedFlows,
    });
    if (queueRes.ok && queueRes.payload.flowPass) {
      const fp = queueRes.payload.flowPass as {
        passCode: string;
        stops: Array<{ venueId: string; venueName: string }>;
      };
      const names = fp.stops.map((s) => s.venueName).join(' → ');
      const departHHMM =
        typeof queueRes.payload.departHHMM === 'string'
          ? queueRes.payload.departHHMM
          : null;
      replyParts.push(
        isEnglish
          ? `I also lined up your fastest route through ${names}${departHHMM ? ` (from ${departHHMM})` : ''} (Queue Pass ${fp.passCode}) on the 3D map.`
          : `V-am pregătit pe hartă și cel mai rapid traseu prin ${names}${departHHMM ? ` (de la ${departHHMM})` : ''} (tichet coadă ${fp.passCode}).`,
      );

      const wantsTwoFoodBreaks =
        /\b(de\s+(?:2|doua)\s+ori|2\s+opriri|twice|two\s+times)\b/.test(norm);
      if (wantsTwoFoodBreaks) {
        const usedIds = new Set(fp.stops.map((s) => s.venueId));
        const secondFood = state.venues.find(
          (v) =>
            v.isLive &&
            v.category === 'food' &&
            v.serviceMode === 'PARALLEL_STATIONS' &&
            !usedIds.has(v.id),
        );
        if (secondFood) {
          replyParts.push(
            isEnglish
              ? `For your second food break between concerts, ${secondFood.name} fits comfortably in the schedule.`
              : `Pentru a doua pauză de masă dintre concerte, vă încape excelent ${secondFood.name}.`,
          );
        }
      }
    }
  }

  // 5. Concert location / schedule follow-up Q&A or generic helpful summary
  if (replyParts.length === 0) {
    const crew = state.crews[crewId]!;
    const asksWhereConcertsAre =
      /\b(concerte\w*|artist\w*|concerts?|sets?|shows?)\b/.test(norm) &&
      /\b(unde|scena|scene|cand|ora|ore|program|where|which stage|when|time)\b/.test(
        norm,
      );

    if (asksWhereConcertsAre) {
      const savedSets = crew.mustSeeSetIds
        .map((id) => state.effectiveLineup.find((s) => s.id === id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
        .sort((a, b) => a.startMinutes - b.startMinutes);

      if (savedSets.length > 0) {
        const details = savedSets
          .map(
            (s) =>
              `${s.artistName}: la ${s.stage} (${s.startHHMM}–${s.endHHMM}, ${s.genre})`,
          )
          .join('; ');
        replyParts.push(
          isEnglish
            ? `Here are the stages and times for your saved concerts: ${details}.`
            : `Concertele voastre salvate sunt: ${details}.`,
        );
      } else {
        const nextThree = state.effectiveLineup
          .filter((s) => s.startMinutes > state.effectiveClockMin)
          .slice(0, 3)
          .map((s) => `${s.artistName} la ${s.stage} (${s.startHHMM}–${s.endHHMM})`)
          .join('; ');
        replyParts.push(
          isEnglish
            ? `You don't have saved concerts yet. Upcoming sets include: ${nextThree}.`
            : `Nu aveți încă niciun concert salvat în plan. Următoarele concerte sunt: ${nextThree}.`,
        );
      }
    } else {
      const fittingExperiences = state.venues.filter(
        (v) =>
          v.isLive &&
          v.equivalenceGroup &&
          v.batchCapacity >= crew.groupSize,
      );
      const fastFood = matchFlowVenuesOrCategory('food', state.venues)
        .matchedVenues[0];

      if (fittingExperiences.length > 0) {
        const expNames = fittingExperiences
          .map((v) => `${v.name} (max ${v.batchCapacity} pers.)`)
          .join(', ');
        replyParts.push(
          isEnglish
            ? `For your group of ${crew.groupSize}, you all fit together at: ${expNames}. Just tell me what you'd like to book or grab (food, drinks, WC) and which concert you're catching next!`
            : `Pentru grupul vostru de ${crew.groupSize} persoane, încăpeți toți împreună la: ${expNames}${
                fastFood ? `, sau rapid la ${fastFood.name}` : ''
              }. Spune-mi ce vreți să faceți și la ce concert mergeți, iar eu vă rezerv totul automat!`,
        );
      } else {
        replyParts.push(
          `Programul grupului (${crew.groupSize} pers., rezervă ${crew.bufferMinutes} min) este salvat! Spune-mi ce activitate sau oprire (mâncare, bar, WC, Video Booth, VR, Roata) vreți să prindeți.`,
        );
      }
    }
  }

  return {
    replyText: replyParts.join(' '),
    interactionId: state.crews[crewId]?.geminiInteractionId ?? null,
    toolCallsExecuted,
    uiDirectives,
    snapshot: state,
    fallbackUsed: true,
    modelUsed: 'deterministic-solver-fallback',
  };
}

const READ_ONLY_AGENT_TOOLS = new Set([
  'get_festival_context',
  'evaluate_itinerary_and_slots',
  'focus_map_route',
]);

export interface GeminiInteractionCreateRequest {
  model: string;
  input:
    | string
    | Array<{
        type: 'function_result';
        call_id: string;
        name: string;
        result: Array<{ type: 'text'; text: string }>;
      }>;
  system_instruction?: string;
  tools?: typeof AGENT_TOOL_DECLARATIONS;
  generation_config?: {
    thinking_level?: 'low' | 'medium' | 'high';
  };
  previous_interaction_id?: string;
}

export interface GeminiInteractionLike {
  id?: string;
  status?: string;
  output_text?: string | null;
  steps?: unknown[];
}

/**
 * Executes a multi-turn Gemini 3.8 Flash tool-calling turn via the official @google/genai
 * Interactions API, falling back seamlessly to `runDeterministicFallbackPlanner` when
 * GEMINI_API_KEY is not yet configured or if a network/API error occurs.
 */
export interface GeminiInteractionRequestOptions {
  maxRetries?: number;
  retries?: { strategy: 'none' };
  timeout_ms?: number;
}

export interface InteractionsCreateLike {
  create(
    params: GeminiInteractionCreateRequest,
    options?: GeminiInteractionRequestOptions,
  ): Promise<GeminiInteractionLike>;
}

export async function runFestivalAgentTurn(params: {
  repository: FestivalRepository;
  crewId: string;
  message: string;
  recentMessages?: readonly AgentTranscriptTurn[];
  nowMs?: number;
  interactionsClientOverride?: InteractionsCreateLike;
  enableModelFailover?: boolean;
}): Promise<AgentTurnResponse> {
  const nowMs = params.nowMs ?? Date.now();
  const trimmedMessage = params.message.trim();
  const sanitizedRecent = sanitizeTranscriptTurns(params.recentMessages);
  const state0 = await ensureCrewExists(params.repository, params.crewId, nowMs);

  if (!trimmedMessage) {
    return {
      replyText:
        'Spune-mi câți sunteți și ce vreți să faceți în pauză, iar eu vă pregătesc ruta și rezervările!',
      interactionId: state0.crews[params.crewId]?.geminiInteractionId ?? null,
      toolCallsExecuted: [],
      uiDirectives: {},
      snapshot: state0,
      fallbackUsed: true,
      modelUsed: 'deterministic-solver-fallback',
    };
  }

  const apiKey = isLiveGeminiNetworkAllowed() ? resolveGeminiApiKey() : null;
  if (!apiKey && !params.interactionsClientOverride) {
    return runDeterministicFallbackPlanner({
      repository: params.repository,
      crewId: params.crewId,
      message: trimmedMessage,
      nowMs,
      recentMessages: sanitizedRecent,
    });
  }

  try {
    const isLiveUpstream = !params.interactionsClientOverride;
    const failoverEnabled = isLiveUpstream || Boolean(params.enableModelFailover);
    if (failoverEnabled) {
      await hydrateModelCooldownsFromRepository(params.repository);
    }
    const interactionsApi: InteractionsCreateLike =
      params.interactionsClientOverride ??
      new GoogleGenAI({ apiKey: apiKey! }).interactions;
    const turnStartedWallMs = Date.now();
    const nextReqOpts = () =>
      isLiveUpstream ? getLiveRequestOptions(turnStartedWallMs) : undefined;
    const candidateModels = failoverEnabled
      ? orderCandidateModelsByCooldown(GEMINI_LIVE_MODELS)
      : [GEMINI_MODEL_ID];

    const uiDirectives: AgentUiDirectives = {};
    const toolCallsExecuted: ExecutedToolRecord[] = [];
    let latestState = state0;
    const crew = latestState.crews[params.crewId]!;
    const englishRequested = isEnglishPrompt(trimmedMessage);
    const contextHeader = buildCompactContextHeader(latestState, params.crewId);
    const transcriptBlock = formatTranscriptFallbackBlock(
      sanitizedRecent,
      englishRequested,
    );
    const fanPromptLine = englishRequested
      ? `Fan message (IMPORTANT: reply strictly in natural English, translating any Romanian venue/status notes): ${trimmedMessage}`
      : `Mesaj fan: ${trimmedMessage}`;
    const fullInputWithInteractionChain = `${contextHeader}\n${fanPromptLine}`;
    const fullInputWithTranscriptFallback = transcriptBlock
      ? `${contextHeader}\n${transcriptBlock}\n${fanPromptLine}`
      : fullInputWithInteractionChain;

    let activeModel = candidateModels[0]!;
    let interaction: GeminiInteractionLike | undefined;
    let lastStartError: unknown = null;

    for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
      const candidateModel = candidateModels[mIdx]!;
      activeModel = candidateModel;
      const genConfig = getGeminiGenerationConfigForModel(candidateModel);
      try {
        interaction = await interactionsApi.create(
          {
            model: candidateModel,
            input: crew.geminiInteractionId
              ? fullInputWithInteractionChain
              : fullInputWithTranscriptFallback,
            system_instruction: SYSTEM_INSTRUCTION,
            tools: AGENT_TOOL_DECLARATIONS,
            generation_config: genConfig,
            ...(crew.geminiInteractionId
              ? { previous_interaction_id: crew.geminiInteractionId }
              : {}),
          },
          nextReqOpts(),
        );
        lastStartError = null;
        break;
      } catch (firstErr) {
        const errClass = classifyUpstreamGeminiError(firstErr);
        if (failoverEnabled && errClass.failoverEligible) {
          recordModelCooldown(
            candidateModel,
            errClass.retryCooldownMs,
            params.repository,
          );
          lastStartError = firstErr;
          continue;
        }

        // If previous_interaction_id expired or was rejected, retry cleanly without previous_interaction_id
        // while injecting the recent chat transcript fallback so multi-turn memory is preserved!
        if (crew.geminiInteractionId) {
          try {
            interaction = await interactionsApi.create(
              {
                model: candidateModel,
                input: fullInputWithTranscriptFallback,
                system_instruction: SYSTEM_INSTRUCTION,
                tools: AGENT_TOOL_DECLARATIONS,
                generation_config: genConfig,
              },
              nextReqOpts(),
            );
            lastStartError = null;
            break;
          } catch (retryErr) {
            const retryClass = classifyUpstreamGeminiError(retryErr);
            if (failoverEnabled && retryClass.failoverEligible) {
              recordModelCooldown(
                candidateModel,
                retryClass.retryCooldownMs,
                params.repository,
              );
              lastStartError = retryErr;
              continue;
            }
            throw retryErr;
          }
        } else {
          throw firstErr;
        }
      }
    }

    if (!interaction) {
      throw (
        lastStartError ??
        new Error('No Gemini model available to start interaction')
      );
    }

    const handledCallIds = new Set<string>();

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const steps = Array.isArray(interaction.steps) ? interaction.steps : [];

      for (const step of steps) {
        if (
          typeof step === 'object' &&
          step !== null &&
          (step as { type?: unknown }).type === 'function_result' &&
          typeof (step as { call_id?: unknown }).call_id === 'string'
        ) {
          handledCallIds.add((step as { call_id: string }).call_id);
        }
      }

      if (
        interaction.status !== undefined &&
        interaction.status !== 'requires_action'
      ) {
        break;
      }

      const pendingFunctionCalls = steps.filter(
        (
          step,
        ): step is {
          type: 'function_call';
          id: string;
          name: string;
          arguments: Record<string, unknown>;
        } =>
          typeof step === 'object' &&
          step !== null &&
          (step as { type?: unknown }).type === 'function_call' &&
          typeof (step as { id?: unknown }).id === 'string' &&
          (step as { id: string }).id.trim().length > 0 &&
          typeof (step as { name?: unknown }).name === 'string' &&
          !handledCallIds.has((step as { id: string }).id),
      );

      if (pendingFunctionCalls.length === 0) break;

      // Deduplicate IDs within the batch first, then sort by causal priority
      // (so update_crew_plan always executes before booking/routing/evaluation even if emitted out of order)
      const uniqueIndexedCalls: Array<{
        originalIdx: number;
        fc: (typeof pendingFunctionCalls)[number];
      }> = [];
      for (const fc of pendingFunctionCalls) {
        if (handledCallIds.has(fc.id)) continue;
        handledCallIds.add(fc.id);
        uniqueIndexedCalls.push({
          originalIdx: uniqueIndexedCalls.length,
          fc,
        });
      }

      const batchHasGetContext = uniqueIndexedCalls.some(
        (item) => item.fc.name === 'get_festival_context',
      );

      const causallyOrderedCalls = [...uniqueIndexedCalls].sort((a, b) => {
        const pDiff =
          getToolCausalPriority(a.fc.name) - getToolCausalPriority(b.fc.name);
        return pDiff !== 0 ? pDiff : a.originalIdx - b.originalIdx;
      });

      const resultsByOriginalIdx = new Map<
        number,
        {
          type: 'function_result';
          call_id: string;
          name: string;
          result: Array<{ type: 'text'; text: string }>;
        }
      >();

      for (const { originalIdx, fc } of causallyOrderedCalls) {
        const callArgs =
          fc.arguments && typeof fc.arguments === 'object'
            ? fc.arguments
            : {};

        // Never commit a blind booking or queue route in the exact same parallel batch
        // before the model has read the output of get_festival_context!
        if (
          batchHasGetContext &&
          (fc.name === 'book_session_or_join_standby' ||
            fc.name === 'create_queue_route')
        ) {
          resultsByOriginalIdx.set(originalIdx, {
            type: 'function_result',
            call_id: fc.id,
            name: fc.name,
            result: [
              {
                type: 'text',
                text: JSON.stringify({
                  deferredUntilContextRead: true,
                  note: 'get_festival_context just returned the live festival lineup, freeWindows, and venues in this batch. Review that context first and now call this tool in the next step with verified parameters.',
                }),
              },
            ],
          });
          continue;
        }

        const toolRes = await executeAgentTool({
          repository: params.repository,
          crewId: params.crewId,
          toolName: fc.name,
          args: callArgs,
          uiDirectives,
          nowMs: params.nowMs ?? Date.now(),
        });
        latestState = toolRes.snapshot;
        toolCallsExecuted.push({
          name: fc.name,
          args: callArgs,
          ok: toolRes.ok,
          summary: toolRes.summary,
        });

        resultsByOriginalIdx.set(originalIdx, {
          type: 'function_result',
          call_id: fc.id,
          name: fc.name,
          result: [
            {
              type: 'text',
              text: JSON.stringify(toolRes.payload),
            },
          ],
        });
      }

      const toolResultsInput = uniqueIndexedCalls
        .map(({ originalIdx }) => resultsByOriginalIdx.get(originalIdx))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      if (toolResultsInput.length === 0 || !interaction.id) break;

      const currentInteractionId = interaction.id;

      try {
        interaction = await interactionsApi.create(
          {
            model: activeModel,
            previous_interaction_id: currentInteractionId,
            input: toolResultsInput,
            system_instruction: SYSTEM_INSTRUCTION,
            tools: AGENT_TOOL_DECLARATIONS,
            generation_config: getGeminiGenerationConfigForModel(activeModel),
          },
          nextReqOpts(),
        );
      } catch (contErr) {
        const contClass = classifyUpstreamGeminiError(contErr);
        if (!failoverEnabled || !contClass.failoverEligible) {
          throw contErr;
        }

        recordModelCooldown(
          activeModel,
          contClass.retryCooldownMs,
          params.repository,
        );

        const backupModels = orderCandidateModelsByCooldown(
          GEMINI_LIVE_MODELS,
        ).filter((m) => m !== activeModel);
        let recoveredInteraction: GeminiInteractionLike | undefined;
        let lastContError: unknown = contErr;

        for (const backupModel of backupModels) {
          const backupGenConfig =
            getGeminiGenerationConfigForModel(backupModel);
          try {
            // 1. Primary failover path: cross-model function_result continuation via previous_interaction_id
            recoveredInteraction = await interactionsApi.create(
              {
                model: backupModel,
                previous_interaction_id: currentInteractionId,
                input: toolResultsInput,
                system_instruction: SYSTEM_INSTRUCTION,
                tools: AGENT_TOOL_DECLARATIONS,
                generation_config: backupGenConfig,
              },
              nextReqOpts(),
            );
            activeModel = backupModel;
            break;
          } catch (backupErr) {
            const backupClass = classifyUpstreamGeminiError(backupErr);
            if (backupClass.failoverEligible) {
              recordModelCooldown(
                backupModel,
                backupClass.retryCooldownMs,
                params.repository,
              );
              lastContError = backupErr;
              continue;
            }

            // 2. If previous_interaction_id was rejected (e.g. expired), continue on backupModel with fresh state + transcript + tools enabled
            try {
              const langDirective = englishRequested
                ? 'Reply strictly in English.'
                : 'Răspunde scurt și cald în română.';
              const transcriptSection = transcriptBlock
                ? `\n${transcriptBlock}`
                : '';
              recoveredInteraction = await interactionsApi.create(
                {
                  model: backupModel,
                  input: `${buildCompactContextHeader(latestState, params.crewId)}${transcriptSection}\nCererea fanului: "${trimmedMessage}"\nTool-uri deja executate în această tură (NU le reapela pe cele deja reușite; apelează doar un tool rămas neexecutat dacă cererea nu e completă, altfel oferă răspunsul final — ${langDirective}): ${JSON.stringify(
                    toolResultsInput.map((tr) => ({
                      tool: tr.name,
                      result: tr.result[0]?.text,
                    })),
                  )}`,
                  system_instruction: SYSTEM_INSTRUCTION,
                  tools: AGENT_TOOL_DECLARATIONS,
                  generation_config: backupGenConfig,
                },
                nextReqOpts(),
              );
              activeModel = backupModel;
              break;
            } catch (freshBackupErr) {
              const freshClass = classifyUpstreamGeminiError(freshBackupErr);
              if (freshClass.failoverEligible) {
                recordModelCooldown(
                  backupModel,
                  freshClass.retryCooldownMs,
                  params.repository,
                );
                lastContError = freshBackupErr;
                continue;
              }
              throw freshBackupErr;
            }
          }
        }

        if (recoveredInteraction) {
          interaction = recoveredInteraction;
          continue;
        }

        // All candidate models exhausted mid-turn: preserve already-committed solver mutations without double-executing fallback!
        const hasCommittedMutation = toolCallsExecuted.some(
          (t) => t.ok && !READ_ONLY_AGENT_TOOLS.has(t.name),
        );
        if (hasCommittedMutation) {
          interaction = { status: 'completed', output_text: '' };
          break;
        }
        throw lastContError;
      }
    }

    let replyText = (interaction.output_text ?? '').trim();
    if (!replyText && Array.isArray(interaction.steps)) {
      for (let i = interaction.steps.length - 1; i >= 0; i--) {
        const st = interaction.steps[i] as {
          type?: string;
          content?: Array<{ type?: string; text?: string }>;
        };
        if (st.type === 'model_output' && Array.isArray(st.content)) {
          const joined = st.content
            .map((c) => (c.type === 'text' ? c.text ?? '' : ''))
            .join('')
            .trim();
          if (joined) {
            replyText = joined;
            break;
          }
        }
      }
    }

    const mutatingSummaries = toolCallsExecuted
      .filter((t) => t.ok && !READ_ONLY_AGENT_TOOLS.has(t.name))
      .map((t) => t.summary);

    // If the interaction did not complete cleanly and produced neither text nor any state mutation,
    // route into the deterministic solver fallback rather than returning a fabricated confirmation!
    if (
      interaction.status !== 'completed' &&
      !replyText &&
      mutatingSummaries.length === 0
    ) {
      throw new Error(
        `Gemini interaction ended without output or action (status: ${interaction.status ?? 'unknown'})`,
      );
    }

    // Only persist geminiInteractionId onto CrewProfile when interaction reached terminal 'completed' state
    let persistedInteractionId: string | null =
      latestState.crews[params.crewId]?.geminiInteractionId ?? null;
    if (
      interaction.status === 'completed' &&
      typeof interaction.id === 'string' &&
      interaction.id.trim().length > 0
    ) {
      const saved = await params.repository.executeCommand(
        {
          type: 'UPSERT_CREW',
          crewId: params.crewId,
          geminiInteractionId: interaction.id,
          claimHuman: true,
        },
        params.nowMs ?? Date.now(),
      );
      latestState = saved.snapshot;
      persistedInteractionId = interaction.id;
    }

    if (!replyText) {
      replyText =
        mutatingSummaries.length > 0
          ? englishRequested
            ? `Done! ${mutatingSummaries.join(' ')} Check your 3D map or active passes.`
            : `${mutatingSummaries.join(' ')} Verifică harta sau biletele active.`
          : englishRequested
            ? 'Tell me which experience or quick stop you want to catch between concerts and I will set up your route right away!'
            : 'Spune-mi ce activitate sau oprire vreți să prindeți în pauză și vă pregătesc imediat traseul!';
    }

    return {
      replyText,
      interactionId: persistedInteractionId,
      toolCallsExecuted,
      uiDirectives,
      snapshot: latestState,
      fallbackUsed: false,
      modelUsed: activeModel,
    };
  } catch (error) {
    const rawErrMsg =
      error instanceof Error ? error.message : String(error ?? 'Unknown error');
    console.warn(
      '[geminiFestivalAgent] Falling back to deterministic solver planner:',
      redactSecretText(rawErrMsg, apiKey),
    );
    return runDeterministicFallbackPlanner({
      repository: params.repository,
      crewId: params.crewId,
      message: trimmedMessage,
      nowMs,
      recentMessages: sanitizedRecent,
    });
  }
}
