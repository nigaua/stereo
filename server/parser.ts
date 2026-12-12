import {
  type FestivalShow,
  type FestivalZone,
  type GroupPlanInput,
  hhmmToMinutes,
  minutesToHHMM,
} from '../src/shared/types';
import { isValidFestivalZone } from './walkingGraph';

const RO_NUMBER_WORDS: Record<string, number> = {
  un: 1,
  una: 1,
  o: 1,
  singur: 1,
  singura: 1,
  doi: 2,
  doua: 2,
  trei: 3,
  patru: 4,
  cinci: 5,
  sase: 6,
  sapte: 7,
  opt: 8,
  noua: 9,
  zece: 10,
  unsprezece: 11,
  doisprezece: 12,
  cincisprezece: 15,
  douazeci: 20,
  treizeci: 30,
};

function stripDiacritics(input: string): string {
  return input
    .replace(/[ăâĂÂ]/g, (ch) => (ch === ch.toUpperCase() ? 'A' : 'a'))
    .replace(/[îÎ]/g, (ch) => (ch === ch.toUpperCase() ? 'I' : 'i'))
    .replace(/[șşȘŞ]/g, (ch) => (ch === ch.toUpperCase() ? 'S' : 's'))
    .replace(/[țţȚŢ]/g, (ch) => (ch === ch.toUpperCase() ? 'T' : 't'));
}

function parseZoneToken(token: string | undefined | null): FestivalZone | null {
  if (!token) return null;
  const norm = stripDiacritics(token).toLowerCase().trim();
  if (norm.startsWith('side')) return 'Side Stage';
  if (norm.startsWith('main')) return 'Main Stage';
  if (norm.startsWith('plaza')) return 'Plaza';
  if (norm.startsWith('west')) return 'West Booth';
  if (norm.startsWith('east')) return 'East Booth';
  return null;
}

function parseRoNumberToken(token: string | undefined): number | null {
  if (!token) return null;
  const norm = stripDiacritics(token).toLowerCase().trim();
  if (norm in RO_NUMBER_WORDS) {
    return RO_NUMBER_WORDS[norm];
  }
  const num = Number(norm);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : null;
}

export function normalizeGroupPlanInput(
  partial: Partial<GroupPlanInput>,
  shows: FestivalShow[],
  festivalClock: number,
): GroupPlanInput {
  const groupName =
    (typeof partial.groupName === 'string' ? partial.groupName.trim() : '') || 'Gașca lui Edi';

  const rawSize = Number(partial.groupSize);
  const groupSize = Number.isFinite(rawSize) && rawSize >= 1 ? Math.round(rawSize) : 4;

  const originZone: FestivalZone = isValidFestivalZone(partial.originZone)
    ? partial.originZone
    : 'Side Stage';

  const stayUntilEnd = Boolean(partial.stayUntilEnd);
  let stayUntilShowId: string | null = null;
  let availableFrom = festivalClock;

  if (stayUntilEnd) {
    const matchedEndShow =
      (partial.stayUntilShowId
        ? shows.find((s) => s.id === partial.stayUntilShowId)
        : undefined) ??
      shows.find((s) => s.stage === originZone && s.kind === 'END') ??
      shows.find((s) => s.id === 'show_side') ??
      shows.find((s) => s.kind === 'END');

    stayUntilShowId = matchedEndShow?.id ?? partial.stayUntilShowId ?? null;
    availableFrom = matchedEndShow
      ? matchedEndShow.timeMinutes
      : typeof partial.availableFrom === 'number' && Number.isFinite(partial.availableFrom)
        ? Math.round(partial.availableFrom)
        : festivalClock;
  } else {
    stayUntilShowId = null;
    availableFrom =
      typeof partial.availableFrom === 'number' && Number.isFinite(partial.availableFrom)
        ? Math.round(partial.availableFrom)
        : festivalClock;
  }

  const bufferMinutes =
    typeof partial.bufferMinutes === 'number' && Number.isFinite(partial.bufferMinutes)
      ? Math.max(0, Math.round(partial.bufferMinutes))
      : 15;

  let nextStage: FestivalZone | null = null;
  let nextShowId: string | null = null;
  let nextShowTime: number | null = null;
  let targetArrival: number | null = null;

  if (partial.nextStage === null) {
    nextStage = null;
    nextShowId = null;
    nextShowTime = null;
    targetArrival = null;
  } else if (isValidFestivalZone(partial.nextStage)) {
    nextStage = partial.nextStage;
    const matchedNextShow =
      typeof partial.nextShowId === 'string'
        ? shows.find((s) => s.id === partial.nextShowId)
        : partial.nextShowId === null
          ? undefined
          : (shows.find((s) => s.stage === nextStage && s.kind === 'START') ??
            shows.find((s) => s.stage === nextStage));

    if (matchedNextShow) {
      nextShowId = matchedNextShow.id;
      nextShowTime = matchedNextShow.timeMinutes;
    } else {
      nextShowId = typeof partial.nextShowId === 'string' ? partial.nextShowId : null;
      nextShowTime =
        typeof partial.nextShowTime === 'number' && Number.isFinite(partial.nextShowTime)
          ? Math.round(partial.nextShowTime)
          : null;
    }
    targetArrival = nextShowTime !== null ? nextShowTime - bufferMinutes : null;
  } else if (typeof partial.nextShowId === 'string') {
    const matchedNextShow = shows.find((s) => s.id === partial.nextShowId);
    if (matchedNextShow) {
      nextStage = matchedNextShow.stage;
      nextShowId = matchedNextShow.id;
      nextShowTime = matchedNextShow.timeMinutes;
      targetArrival = nextShowTime - bufferMinutes;
    }
  }

  return {
    groupName,
    groupSize,
    originZone,
    stayUntilEnd,
    stayUntilShowId,
    availableFrom,
    nextStage,
    nextShowId,
    nextShowTime,
    bufferMinutes,
    targetArrival,
  };
}

export function parseRomanianPlanFallback(
  prompt: string,
  shows: FestivalShow[],
  festivalClock: number,
): GroupPlanInput {
  const trimmed = prompt.trim();
  const norm = stripDiacritics(trimmed).toLowerCase();

  // 1. Group name extraction (default "Gașca lui Edi")
  let groupName = 'Gașca lui Edi';
  const namedGroupMatch =
    /\b((?:ga[sșş]ca|grupul|echipa|trupa)\s+(?:lui\s+)?[A-ZĂÂÎȘȚ][A-Za-zăâîșțĂÂÎȘȚ0-9_-]*(?:\s+[A-ZĂÂÎȘȚ][A-Za-zăâîșțĂÂÎȘȚ0-9_-]*)?)/.exec(
      trimmed,
    );
  if (namedGroupMatch?.[1]) {
    groupName = namedGroupMatch[1].trim();
  }

  // 2. Group size extraction (strip HH:MM and buffer phrases first to avoid confusing 15 min / 20:30 with group size)
  const cleanedForSize = norm
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
    .replace(
      /\b(?:cu\s+)?(\d+|cinci|zece|cincisprezece|douazeci|treizeci)\s*(?:de\s+)?(?:min|minute)\b/g,
      ' ',
    );

  let groupSize = 4;
  const sizePatterns = [
    /\bsuntem\s+(?:un\s+grup\s+de\s+)?(un|una|o|doi|doua|trei|patru|cinci|sase|sapte|opt|noua|zece|\d+)\b/,
    /\b(un|una|o|doi|doua|trei|patru|cinci|sase|sapte|opt|noua|zece|\d+)\s*(?:persoane|pers|oameni|prieteni|insi|fani|membri)\b/,
    /\bgrup\s+de\s+(un|una|doi|doua|trei|patru|cinci|sase|sapte|opt|noua|zece|\d+)\b/,
    /\b(doi|doua|trei|patru|cinci|sase|sapte|opt|noua|zece|\d+)\b/,
  ];
  for (const pattern of sizePatterns) {
    const match = pattern.exec(cleanedForSize);
    const parsed = parseRoNumberToken(match?.[1]);
    if (parsed !== null) {
      groupSize = parsed;
      break;
    }
  }

  // 3. Stay until end detection
  const stayUntilEnd =
    /\bpana\s+la\s+final(?:ul)?\b/.test(norm) ||
    /\bdupa\s+(?:ce\s+se\s+termina|final(?:ul)?|setul)\b/.test(norm) ||
    /\bla\s+final(?:ul)?\s+(?:de\s+la|setului)\b/.test(norm);

  // 4. Origin zone detection
  let originZone: FestivalZone | null = null;
  const originPatterns = [
    /\bpana\s+la\s+final(?:ul)?\s+(?:la|de\s+la|pe|din|in)\s+(side(?:\s+stage)?|main(?:\s+stage)?|plaza|west(?:\s+booth)?|east(?:\s+booth)?)\b/,
    /\b(?:suntem|stam|plecam|acum\s+suntem|ne\s+aflam)(?:\s+[a-z0-9\s]{0,30}?)?\s+(?:la|in|pe|din|de\s+la)\s+(side(?:\s+stage)?|main(?:\s+stage)?|plaza|west(?:\s+booth)?|east(?:\s+booth)?)\b/,
    /^(?:[^.!?;]*?)\b(?:la|in|din|de\s+la)\s+(side(?:\s+stage)?|main(?:\s+stage)?|plaza|west(?:\s+booth)?|east(?:\s+booth)?)\b/,
  ];
  for (const pattern of originPatterns) {
    const match = pattern.exec(norm);
    const zone = parseZoneToken(match?.[1]);
    if (zone) {
      originZone = zone;
      break;
    }
  }
  if (!originZone) {
    originZone = stayUntilEnd ? 'Side Stage' : 'Plaza';
  }

  // 5. Explicit departure time when not staying until end
  let availableFrom = festivalClock;
  if (!stayUntilEnd) {
    const departMatch =
      /\b(?:disponibili|plecam|liberi|putem\s+pleca)\s+(?:de\s+)?la\s+(\d{1,2}:\d{2})\b/.exec(
        norm,
      );
    if (departMatch?.[1]) {
      try {
        availableFrom = hhmmToMinutes(departMatch[1]);
      } catch {
        availableFrom = festivalClock;
      }
    }
  }

  // 6. Buffer minutes before onward concert (default 15)
  let bufferMinutes = 15;
  const bufferMatch =
    /\b(?:cu\s+)?(\d+|cinci|zece|cincisprezece|douazeci|treizeci)\s*(?:de\s+)?(?:min|minute)\s+(?:inainte|rezerva|buffer)\b/.exec(
      norm,
    );
  if (bufferMatch?.[1]) {
    const parsedBuf = parseRoNumberToken(bufferMatch[1]);
    if (parsedBuf !== null) {
      bufferMinutes = parsedBuf;
    }
  }

  // 7. Onward concert / stage detection (nullable!)
  const explicitNoConcert =
    /\bfara\s+(?:alt\s+|vreun\s+|urmatorul\s+)?concert\b/.test(norm) ||
    /\bnu\s+(?:mai\s+)?(?:avem|mergem\s+la)\s+(?:alt\s+)?concert\b/.test(norm);

  let nextStage: FestivalZone | null = null;
  let nextShowId: string | null = null;
  let nextShowTime: number | null = null;

  if (!explicitNoConcert) {
    const onwardStageMatch =
      /\b(?:vrem\s+sa\s+(?:fim|ajungem|mergem|prindem)|sa\s+(?:fim|ajungem|prindem)|mergem\s+(?:apoi\s+)?la|apoi\s+(?:mergem\s+)?la|dupa\s+(?:aceea|aia|filmare|videoclip)\s+(?:mergem\s+|vrem\s+)?la)\s+(?:scena\s+)?(main(?:\s+stage)?|side(?:\s+stage)?|plaza)\b/.exec(
        norm,
      );

    if (onwardStageMatch?.[1]) {
      nextStage = parseZoneToken(onwardStageMatch[1]);
    }

    const concertClauseMatch =
      /\b(?:inainte\s+de\s+concert(?:ul)?|pentru\s+concert(?:ul)?|prindem\s+concert(?:ul)?|la\s+concert(?:ul)?|headliner(?:-?ul)?)\b([^.!?]{0,50})/.exec(
        norm,
      );

    if (concertClauseMatch) {
      const tail = concertClauseMatch[0];
      if (!nextStage) {
        const tailZoneMatch = /\b(main(?:\s+stage)?|side(?:\s+stage)?)\b/.exec(tail);
        if (tailZoneMatch?.[1]) {
          nextStage = parseZoneToken(tailZoneMatch[1]);
        }
      }

      const timeInTailMatch = /\b(\d{1,2}:\d{2})\b/.exec(tail);
      let explicitConcertMins: number | null = null;
      if (timeInTailMatch?.[1]) {
        try {
          explicitConcertMins = hhmmToMinutes(timeInTailMatch[1]);
        } catch {
          explicitConcertMins = null;
        }
      }

      if (explicitConcertMins !== null) {
        const matchingShow =
          shows.find((s) => s.kind === 'START' && s.timeMinutes === explicitConcertMins) ??
          (nextStage ? shows.find((s) => s.stage === nextStage && s.kind === 'START') : undefined);
        if (matchingShow) {
          nextStage = nextStage ?? matchingShow.stage;
          nextShowId = matchingShow.id;
          nextShowTime =
            matchingShow.timeMinutes === explicitConcertMins
              ? matchingShow.timeMinutes
              : explicitConcertMins;
          if (matchingShow.timeMinutes !== explicitConcertMins) {
            // Custom user-specified concert time overriding show default
            nextShowId = null;
          }
        } else {
          nextStage = nextStage ?? 'Main Stage';
          nextShowId = null;
          nextShowTime = explicitConcertMins;
        }
      } else if (!nextStage) {
        const startShow =
          shows.find((s) => s.id === 'show_main') ?? shows.find((s) => s.kind === 'START');
        if (startShow) {
          nextStage = startShow.stage;
          nextShowId = startShow.id;
          nextShowTime = startShow.timeMinutes;
        }
      }
    }

    if (nextStage && nextShowId === null && nextShowTime === null) {
      const stageShow =
        shows.find((s) => s.stage === nextStage && s.kind === 'START') ??
        shows.find((s) => s.stage === nextStage);
      if (stageShow) {
        nextShowId = stageShow.id;
        nextShowTime = stageShow.timeMinutes;
      }
    }
  }

  return normalizeGroupPlanInput(
    {
      groupName,
      groupSize,
      originZone,
      stayUntilEnd,
      availableFrom,
      nextStage,
      nextShowId,
      nextShowTime,
      bufferMinutes,
    },
    shows,
    festivalClock,
  );
}

function buildLlmSystemPrompt(shows: FestivalShow[], festivalClock: number): string {
  const showsSummary = shows
    .map(
      (s) =>
        `- id="${s.id}", stage="${s.stage}", title="${s.title}", kind="${s.kind}", time="${minutesToHHMM(s.timeMinutes)}" (${s.timeMinutes} min)`,
    )
    .join('\n');

  return [
    'You extract structured festival group plans from Romanian fan input for SetRoute at NIBIRU.',
    `Current festivalClock: ${minutesToHHMM(festivalClock)} (${festivalClock} minutes).`,
    'Valid FestivalZone values: "Side Stage", "Main Stage", "Plaza", "West Booth", "East Booth".',
    'Live shows:',
    showsSummary,
    'Return ONLY a JSON object with keys:',
    '{ "groupName": string, "groupSize": number, "originZone": FestivalZone, "stayUntilEnd": boolean, "stayUntilShowId": string | null, "availableFrom": number, "nextStage": FestivalZone | null, "nextShowId": string | null, "nextShowTime": number | null, "bufferMinutes": number }',
    'CRITICAL: If the user does NOT mention an onward concert or next stage to reach afterwards, set nextStage, nextShowId, and nextShowTime all to null. Default groupName to "Gașca lui Edi" and bufferMinutes to 15.',
  ].join('\n');
}

async function tryParseWithGemini(
  prompt: string,
  shows: FestivalShow[],
  festivalClock: number,
  apiKey: string,
): Promise<GroupPlanInput> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(2500),
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: buildLlmSystemPrompt(shows, festivalClock) }],
      },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}`);
  }
  const body = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = body.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('Empty Gemini response');
  }
  const parsed = JSON.parse(rawText) as Partial<GroupPlanInput>;
  return normalizeGroupPlanInput(parsed, shows, festivalClock);
}

async function tryParseWithOpenAI(
  prompt: string,
  shows: FestivalShow[],
  festivalClock: number,
  apiKey: string,
): Promise<GroupPlanInput> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(2500),
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: buildLlmSystemPrompt(shows, festivalClock) },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI HTTP ${res.status}`);
  }
  const body = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = body.choices?.[0]?.message?.content;
  if (!rawText) {
    throw new Error('Empty OpenAI response');
  }
  const parsed = JSON.parse(rawText) as Partial<GroupPlanInput>;
  return normalizeGroupPlanInput(parsed, shows, festivalClock);
}

export async function parseRomanianPlan(
  prompt: string,
  shows: FestivalShow[],
  festivalClock: number,
): Promise<{ plan: GroupPlanInput; parserSource: 'AI' | 'FALLBACK' }> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openAiKey = process.env.OPENAI_API_KEY?.trim();

  if (geminiKey) {
    try {
      const plan = await tryParseWithGemini(prompt, shows, festivalClock, geminiKey);
      return { plan, parserSource: 'AI' };
    } catch {
      // Fall back deterministically
    }
  } else if (openAiKey) {
    try {
      const plan = await tryParseWithOpenAI(prompt, shows, festivalClock, openAiKey);
      return { plan, parserSource: 'AI' };
    } catch {
      // Fall back deterministically
    }
  }

  return {
    plan: parseRomanianPlanFallback(prompt, shows, festivalClock),
    parserSource: 'FALLBACK',
  };
}
