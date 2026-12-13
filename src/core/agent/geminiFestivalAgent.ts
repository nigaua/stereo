import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { FestivalStateSnapshot } from '../domain/types.js';
import type { FestivalRepository } from '../repository/festivalRepository.js';
import {
  AGENT_TOOL_DECLARATIONS,
  ensureCrewExists,
  executeAgentTool,
  matchArtistSet,
  matchEquivalenceGroup,
  matchFlowVenuesOrCategory,
  normalizeText,
  type AgentUiDirectives,
  type ExecutedToolRecord,
} from './agentTools.js';

export const GEMINI_MODEL_ID = 'gemini-3.8-flash';
export const GEMINI_LIVE_MODELS = [
  GEMINI_MODEL_ID,
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
] as const;
export type GeminiLiveModelId = (typeof GEMINI_LIVE_MODELS)[number];

export const GEMINI_GENERATION_CONFIG = {
  thinking_level: 'low',
} as const;
const LIVE_REQUEST_OPTIONS: GeminiInteractionRequestOptions = {
  maxRetries: 0,
  retries: { strategy: 'none' },
  timeout_ms: 25_000,
};
const MAX_TOOL_ROUNDS = 5;

const modelCooldownUntilMs = new Map<string, number>();

export function resetGeminiModelCooldownsForTests(): void {
  modelCooldownUntilMs.clear();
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

function recordModelCooldown(modelId: string, retryCooldownMs: number): void {
  modelCooldownUntilMs.set(modelId, Date.now() + Math.max(5_000, retryCooldownMs));
}

function orderCandidateModelsByCooldown(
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
    /\b(suntem|sunt|vrem|vreau|pana|inainte|dupa|scena|persoane|prieteni|mancare|toaleta|roata|cabina|acceptam|refuzam|refuz|bilet|coada|unde|putem|impreuna|acum|salut|merge|mergem|stam)\b/.test(
      norm,
    );
  if (hasRoMarkers) return false;
  return /\b(we|are|friends|people|group|party|want|book|before|after|stage|buffer|minute|minutes|food|toilet|restroom|drinks|wheel|booth|arena|please|where|can|accept|decline|refuse|keep|our|route|queue)\b/.test(
    norm,
  );
}

function redactSecretText(raw: string, secret: string | null): string {
  if (!secret || secret.length < 8) return raw;
  return raw.split(secret).join('[REDACTED_KEY]');
}

function getToolCausalPriority(toolName: string): number {
  switch (toolName) {
    case 'get_festival_context':
      return 0;
    case 'update_crew_plan':
      return 1;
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
Misiunea ta: fanul îți spune simplu câți sunt și ce ar vrea să facă, iar tu te ocupi de TOT în spate prin tool-uri și îi livrezi direct rezultatul gata rezolvat!

Reguli stricte de experiență (UX fără confuzie):
1. NU explica niciodată matematica internă, grafuri, hop-uri, scoruri de utilitate, bin-packing sau nume tehnice de funcții. Vorbește scurt, cald, clar și direct (maxim 2-4 propoziții scurte), fără simboluri Markdown (** sau \`).
2. Nu ghici NICIODATĂ timpii de mers, cozile sau locurile libere: folosește ÎNTOTDEAUNA tool-urile (update_crew_plan, evaluate_itinerary_and_slots, book_session_or_join_standby, create_queue_route, respond_to_swap_offer, focus_map_route).
3. Când utilizatorul își spune planul (ex: câți sunt, la ce scenă stau și până la ce oră/artist, ce activitate sau mâncare/WC vor și la ce concert merg după):
   - Apelează update_crew_plan cu toți parametrii detectați (inclusiv stayUntilArtistOrTimeQuery dacă menționează până la ce oră sau artist stau la scena curentă). Poți emite în aceeași rundă update_crew_plan urmat de book_session_or_join_standby și/sau create_queue_route — tool-urile sunt executate strict în ordine!
   - Dacă vor o experiență cu programare (Video Booth, VR Laser Arena, Giant Wheel, Custom Sneaker Bar), apelează book_session_or_join_standby (rezervă direct cea mai bună tură liberă sau îi pune automat în așteptare pe ambele locații echivalente dacă tura potrivită e ocupată, și focalizează automat harta 3D — nu apela focus_map_route după).
   - Dacă vor mâncare, bar, toaletă sau merch, apelează create_queue_route ca să le emiți direct traseul rapid pe hartă (focalizează automat harta 3D — nu apela focus_map_route după).
   - Dacă există o ofertă în așteptare (ofertePending != 0 în CONTEXT LIVE) și fanul confirmă (ex: "Accept", "Acceptăm", "Da", "Ok", "Yes") sau refuză (ex: "Refuz", "Nu", "Decline", "No"), apelează direct respond_to_swap_offer cu decision="ACCEPT" sau "DECLINE".
   - Dacă grupul depășește capacitatea maximă a unei cabine (ex: 5 persoane la un Video Booth de max 4), apelează update_crew_plan și book_session_or_join_standby, apoi spune-le clar că grupul rămâne împreună și recomandă-le o experiență unde încap toți (VR Laser Arena max 6 sau Nibiru Giant Wheel max 12).
4. LIMBA RĂSPUNSULUI (STRICT): Dacă mesajul fanului este în engleză, răspunde EXCLUSIV în engleză (chiar dacă datele din CONTEXT LIVE și rezultatele tool-urilor sunt în română). Dacă mesajul este în română, răspunde în română.`;

/**
 * Resolves GEMINI_API_KEY from process.env, and in local Node dev also inspects .env.local
 * dynamically so pasting the key into .env.local activates Gemini 3.8 Flash immediately without restart.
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

function buildCompactContextHeader(
  state: FestivalStateSnapshot,
  crewId: string,
): string {
  const crew = state.crews[crewId];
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
  const savedConcerts = (crew?.mustSeeSetIds ?? [])
    .map((id) => state.effectiveLineup.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .sort((a, b) => a.startMinutes - b.startMinutes)
    .map((s) => `${s.artistName} (${s.startHHMM}-${s.endHHMM} @ ${s.stage})`)
    .join(', ');

  return [
    `[CONTEXT LIVE: ora=${state.effectiveClockHHMM}`,
    `crew=${crew?.name ?? crewId} (${crew?.groupSize ?? 2} pers., zona=${crew?.originAnchorId ?? 'ENTRY_QR'}, buffer=${crew?.bufferMinutes ?? 15}m)`,
    `stamPanaLa=${boundSet ? `${boundSet.artistName} (${boundSet.endHHMM} @ ${boundSet.stage})` : '-'}`,
    `concerteSelectate=${savedConcerts || '0'}`,
    `rezervari=${activeBookings.map((b) => `${b.venueName} ${state.sessions[b.sessionId]?.startHHMM ?? ''}`).join(', ') || '0'}`,
    `traseuCoada=${activeFlowPasses.map((fp) => fp.stops.map((st) => st.venueName).join('->')).join(', ') || '0'}`,
    `asteptare=${activeStandby.map((s) => s.equivalenceGroup).join(', ') || '0'}`,
    `ofertePending=${
      pendingOffers
        .map((o) => {
          const hop = o.hops.find((h) => h.crewId === crewId);
          return hop
            ? `${o.id}(${hop.toVenueName} ${hop.toSessionStartHHMM}-${hop.toSessionEndHHMM})`
            : o.id;
        })
        .join(', ') || '0'
    }]`,
  ].join(' | ');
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
}): Promise<AgentTurnResponse> {
  const { repository, crewId, message, nowMs } = params;
  let state = await ensureCrewExists(repository, crewId, nowMs);
  const norm = normalizeText(message);
  const isEnglish =
    /\b(we are|group of|party of|want to|before|stage|please)\b/i.test(message) &&
    !/\b(suntem|vrem|pana|inainte|scena|persoane)\b/i.test(norm);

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

  // Detect any mentioned lineup artists (or "concertul de la 20:30 de pe Main Stage")
  const mentionedArtistQueries: string[] = [];
  for (const set of state.effectiveLineup) {
    const matched = matchArtistSet(set.artistName, [set]);
    const normArtist = normalizeText(set.artistName);
    const primaryToken = normArtist
      .split(' ')
      .find((t) => t.length >= 4 && t !== 'crew' && t !== 'live');
    if (
      norm.includes(normArtist) ||
      (primaryToken && norm.includes(primaryToken))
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
  }

  if (/\b(mai devreme|earlier|flexibil|deschisi)\b/.test(norm)) {
    updateArgs.flexibility = 'EARLIER_PREFERRED';
  } else if (/\b(strict|fix|nu schimb)\b/.test(norm)) {
    updateArgs.flexibility = 'STRICT';
  }

  // Detect flow categories requested
  const requestedFlows: string[] = [];
  if (
    /\b(burger|taco|ramen|mancare|mancam|foame|food)\b/.test(norm)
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
        stops: Array<{ venueName: string }>;
      };
      const names = fp.stops.map((s) => s.venueName).join(' → ');
      replyParts.push(
        isEnglish
          ? `I also lined up your fastest route through ${names} (Queue Pass ${fp.passCode}) on the 3D map.`
          : `V-am pregătit pe hartă și cel mai rapid traseu prin ${names} (tichet coadă ${fp.passCode}).`,
      );
    }
  }

  // 5. Generic helpful summary if user asked an open question (e.g., "Suntem 5, ce activitate ne incape?")
  if (replyParts.length === 0) {
    const crew = state.crews[crewId]!;
    const fittingExperiences = state.venues.filter(
      (v) =>
        v.isLive &&
        v.equivalenceGroup &&
        v.batchCapacity >= crew.groupSize,
    );
    const fastFood = matchFlowVenuesOrCategory('food', state.venues).matchedVenues[0];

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
  nowMs?: number;
  interactionsClientOverride?: InteractionsCreateLike;
  enableModelFailover?: boolean;
}): Promise<AgentTurnResponse> {
  const nowMs = params.nowMs ?? Date.now();
  const trimmedMessage = params.message.trim();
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

  const apiKey = resolveGeminiApiKey();
  if (!apiKey && !params.interactionsClientOverride) {
    return runDeterministicFallbackPlanner({
      repository: params.repository,
      crewId: params.crewId,
      message: trimmedMessage,
      nowMs,
    });
  }

  try {
    const isLiveUpstream = !params.interactionsClientOverride;
    const failoverEnabled = isLiveUpstream || Boolean(params.enableModelFailover);
    const interactionsApi: InteractionsCreateLike =
      params.interactionsClientOverride ??
      new GoogleGenAI({ apiKey: apiKey! }).interactions;
    const reqOpts = isLiveUpstream ? LIVE_REQUEST_OPTIONS : undefined;
    const candidateModels = failoverEnabled
      ? orderCandidateModelsByCooldown(GEMINI_LIVE_MODELS)
      : [GEMINI_MODEL_ID];

    const uiDirectives: AgentUiDirectives = {};
    const toolCallsExecuted: ExecutedToolRecord[] = [];
    let latestState = state0;
    const crew = latestState.crews[params.crewId]!;
    const englishRequested = isEnglishPrompt(trimmedMessage);
    const contextHeader = buildCompactContextHeader(latestState, params.crewId);
    const fullInput = englishRequested
      ? `${contextHeader}\nFan message (IMPORTANT: reply strictly in natural English, translating any Romanian venue/status notes): ${trimmedMessage}`
      : `${contextHeader}\nMesaj fan: ${trimmedMessage}`;

    let activeModel = candidateModels[0]!;
    let interaction: GeminiInteractionLike | undefined;
    let lastStartError: unknown = null;

    for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
      const candidateModel = candidateModels[mIdx]!;
      activeModel = candidateModel;
      try {
        interaction = await interactionsApi.create(
          {
            model: candidateModel,
            input: fullInput,
            system_instruction: SYSTEM_INSTRUCTION,
            tools: AGENT_TOOL_DECLARATIONS,
            generation_config: GEMINI_GENERATION_CONFIG,
            ...(crew.geminiInteractionId
              ? { previous_interaction_id: crew.geminiInteractionId }
              : {}),
          },
          reqOpts,
        );
        lastStartError = null;
        break;
      } catch (firstErr) {
        const errClass = classifyUpstreamGeminiError(firstErr);
        if (failoverEnabled && errClass.failoverEligible) {
          if (isLiveUpstream) {
            recordModelCooldown(candidateModel, errClass.retryCooldownMs);
          }
          lastStartError = firstErr;
          continue;
        }

        // If previous_interaction_id expired or was rejected, retry cleanly without previous_interaction_id
        if (crew.geminiInteractionId) {
          try {
            interaction = await interactionsApi.create(
              {
                model: candidateModel,
                input: fullInput,
                system_instruction: SYSTEM_INSTRUCTION,
                tools: AGENT_TOOL_DECLARATIONS,
                generation_config: GEMINI_GENERATION_CONFIG,
              },
              reqOpts,
            );
            lastStartError = null;
            break;
          } catch (retryErr) {
            const retryClass = classifyUpstreamGeminiError(retryErr);
            if (failoverEnabled && retryClass.failoverEligible) {
              if (isLiveUpstream) {
                recordModelCooldown(candidateModel, retryClass.retryCooldownMs);
              }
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
            generation_config: GEMINI_GENERATION_CONFIG,
          },
          reqOpts,
        );
      } catch (contErr) {
        const contClass = classifyUpstreamGeminiError(contErr);
        if (!failoverEnabled || !contClass.failoverEligible) {
          throw contErr;
        }

        if (isLiveUpstream) {
          recordModelCooldown(activeModel, contClass.retryCooldownMs);
        }

        const backupModels = orderCandidateModelsByCooldown(
          GEMINI_LIVE_MODELS,
        ).filter((m) => m !== activeModel);
        let recoveredInteraction: GeminiInteractionLike | undefined;
        let lastContError: unknown = contErr;

        for (const backupModel of backupModels) {
          try {
            // 1. Primary failover path: cross-model function_result continuation via previous_interaction_id
            recoveredInteraction = await interactionsApi.create(
              {
                model: backupModel,
                previous_interaction_id: currentInteractionId,
                input: toolResultsInput,
                system_instruction: SYSTEM_INSTRUCTION,
                tools: AGENT_TOOL_DECLARATIONS,
                generation_config: GEMINI_GENERATION_CONFIG,
              },
              reqOpts,
            );
            activeModel = backupModel;
            break;
          } catch (backupErr) {
            const backupClass = classifyUpstreamGeminiError(backupErr);
            if (backupClass.failoverEligible) {
              if (isLiveUpstream) {
                recordModelCooldown(backupModel, backupClass.retryCooldownMs);
              }
              lastContError = backupErr;
              continue;
            }

            // 2. If previous_interaction_id was rejected (e.g. expired), continue on backupModel with fresh state + tools enabled
            try {
              const langDirective = englishRequested
                ? 'Reply strictly in English.'
                : 'Răspunde scurt și cald în română.';
              recoveredInteraction = await interactionsApi.create(
                {
                  model: backupModel,
                  input: `${buildCompactContextHeader(latestState, params.crewId)}\nCererea fanului: "${trimmedMessage}"\nTool-uri deja executate în această tură (NU le reapela pe cele deja reușite; apelează doar un tool rămas neexecutat dacă cererea nu e completă, altfel oferă răspunsul final — ${langDirective}): ${JSON.stringify(
                    toolResultsInput.map((tr) => ({
                      tool: tr.name,
                      result: tr.result[0]?.text,
                    })),
                  )}`,
                  system_instruction: SYSTEM_INSTRUCTION,
                  tools: AGENT_TOOL_DECLARATIONS,
                  generation_config: GEMINI_GENERATION_CONFIG,
                },
                reqOpts,
              );
              activeModel = backupModel;
              break;
            } catch (freshBackupErr) {
              const freshClass = classifyUpstreamGeminiError(freshBackupErr);
              if (freshClass.failoverEligible) {
                if (isLiveUpstream) {
                  recordModelCooldown(backupModel, freshClass.retryCooldownMs);
                }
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
    });
  }
}
