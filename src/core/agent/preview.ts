import { GoogleGenAI } from '@google/genai';
import {
  classifyUpstreamGeminiError,
  GEMINI_LIVE_MODELS,
  getGeminiGenerationConfigForModel,
  hydrateModelCooldownsFromRepository,
  isLiveGeminiNetworkAllowed,
  orderCandidateModelsByCooldown,
  recordModelCooldown,
  resolveGeminiApiKey,
} from './geminiFestivalAgent.js';
import { matchAnchorZone, matchEquivalenceGroup, normalizeText } from './agentTools.js';
import { choiceKey, guide, type Intent, type Preferences } from './guidance.js';
import {
  InMemoryCasFestivalRepository,
  type FestivalRepository,
} from '../repository/festivalRepository.js';
import type { FestivalStateSnapshot } from '../domain/types.js';
import { isValidFestivalZone, parseFestivalHHMMToMinutes } from '../../data/mockVenues.js';

const categories = ['food', 'drinks', 'merch', 'toilet', 'entertainment'];
function list(input: unknown) {
  return Array.isArray(input) ? categories.filter((c) => input.includes(c)) : [];
}
const inRange = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
function clean(input: unknown, s: FestivalStateSnapshot) {
  const raw = (input ?? {}) as Intent;
  const out: Intent = {};
  const cats = list(raw.categories);
  if (cats.length) out.categories = cats;
  if (inRange(raw.buffer, 5, 30)) out.buffer = raw.buffer;
  if (inRange(raw.groupSize, 1, 20)) out.groupSize = raw.groupSize;
  if (inRange(raw.budget, 0, 500)) out.budget = raw.budget;
  if (inRange(raw.availableFrom, 960, 1620)) out.availableFrom = raw.availableFrom;
  if (inRange(raw.maxMinutes, 1, 660)) out.maxMinutes = raw.maxMinutes;
  if (isValidFestivalZone(raw.origin)) out.origin = raw.origin;
  if (raw.priority && ['price', 'walk', 'time'].includes(raw.priority)) out.priority = raw.priority;
  if (raw.artist && s.effectiveLineup.some((a) => a.id === raw.artist)) out.artist = raw.artist;
  const venue = s.venues.find((v) => v.id === raw.venue);
  if (venue) {
    out.venue = venue.id;
    out.categories ??= [venue.category];
    if (venue.equivalenceGroup) out.experience = venue.equivalenceGroup;
  }
  if (raw.experience && s.venues.some((v) => v.equivalenceGroup === raw.experience))
    out.experience = raw.experience;
  if (out.experience && !out.categories?.includes('entertainment'))
    out.categories = [...(out.categories ?? []), 'entertainment'];
  return out;
}
export function localIntent(text: string, state: FestivalStateSnapshot): Intent {
  const q = normalizeText(text),
    cats: string[] = [];
  const raw: Intent = {};
  if (/\b(manca\w*|manan\w*|foame|pranz|cina|eat\w*|food|hungry|meal|burger\w*|taco\w*|ramen)\b/.test(q))
    cats.push('food');
  if (/\b(wc|toalet\w*|toilet\w*|bathroom|restroom|baie)\b/.test(q)) cats.push('toilet');
  if (/\b(apa|bar|baut\w*|bea\w*|drink\w*|bere|cocktail|water|sete)\b/.test(q)) cats.push('drinks');
  if (/\b(merch|tricou|hanorac|shop|magazin)\b/.test(q)) cats.push('merch');
  const experience = matchEquivalenceGroup(q);
  if (experience || /\b(activitat\w*|experient\w*|experience\w*|activit\w*|fun|distract\w*)/.test(q))
    cats.push('entertainment');
  if (experience) raw.experience = experience;
  if (cats.length) raw.categories = cats;
  const venue = state.venues.find(
    (v) =>
      q.includes(normalizeText(v.name)) ||
      ['burger', 'ramen', 'taco'].some((x) => q.includes(x) && v.id.includes(x)),
  );
  if (venue) {
    raw.venue = venue.id;
    raw.categories ??= [venue.category];
  }
  const artist = state.effectiveLineup.find((a) => q.includes(normalizeText(a.artistName)));
  if (artist) raw.artist = artist.id;
  const origin = matchAnchorZone(q.split(/pana la|inainte de|before |apoi |then /)[0]);
  if (origin) raw.origin = origin;
  const words = q.replace(
    /\b(unu|una|one|doi|doua|two|trei|three|patru|four|cinci|five|sase|six)\b/g,
    (x) =>
      String(
        1 +
          [
            ['unu', 'una', 'one'],
            ['doi', 'doua', 'two'],
            ['trei', 'three'],
            ['patru', 'four'],
            ['cinci', 'five'],
            ['sase', 'six'],
          ].findIndex((row) => row.includes(x)),
      ),
  );
  const size =
    words.match(/(?:suntem|we are|group of|grup de) (\d+)\b/)?.[1] ??
    words.match(/\b(\d+) (?:pers|prieteni|people|friends)/)?.[1];
  if (size) raw.groupSize = +size;
  if (/singur|solo|just me|doar eu/.test(q)) raw.groupSize = 1;
  const cost = q.match(/(\d+)\s*(lei|ron)\b/);
  if (cost) raw.budget = +cost[1];
  const minutes = q.match(/(\d+)\s*min/);
  if (minutes) {
    if (/inainte|early|buffer|rezerva|before/.test(q)) raw.buffer = +minutes[1];
    else raw.maxMinutes = +minutes[1];
  }
  const time = q.match(/(?:pana la|until|plecam la|from) (\d{1,2}:\d\d)/);
  if (time) raw.availableFrom = parseFestivalHHMMToMinutes(time[1]) ?? undefined;
  if (/ieftin|cheap|cost|buget|affordable/.test(q)) raw.priority = 'price';
  else if (/aproape|merg.*mai putin|mai putin.*mers|closest|walk less|less walk|near/.test(q))
    raw.priority = 'walk';
  else if (/rapid|fast|quick/.test(q)) raw.priority = 'time';
  return clean(raw, state);
}
export async function previewTurn(
  repository: FestivalRepository,
  crewId: string,
  body: Record<string, unknown>,
  now = Date.now(),
  key = isLiveGeminiNetworkAllowed() ? resolveGeminiApiKey() : null,
) {
  const snapshot = await repository.getSnapshot(now);
  const crew = snapshot.crews[crewId];
  if (!crew) throw Error('Grup inexistent');
  const prefs: Preferences = {
    budget: inRange(body.budget, 0, 500) ? body.budget : 60,
    likes: Array.isArray(body.likes) ? list(body.likes) : categories.filter((c) => c !== 'toilet'),
  };
  const previous = clean(body.previous, snapshot);
  const message = String(body.message ?? '')
    .trim()
    .slice(0, 1000);
  let change = localIntent(message, snapshot),
    modelUsed = 'local';
  if (message && key) {
    await hydrateModelCooldownsFromRepository(repository);
    const client = new GoogleGenAI({ apiKey: key });
    const input = JSON.stringify({
      message,
      previous,
      prefs,
      partySize: crew.groupSize,
      origin: crew.originAnchorId,
      buffer: crew.bufferMinutes,
      selected: crew.mustSeeSetIds,
      now: snapshot.effectiveClockHHMM,
      artists: snapshot.effectiveLineup.map((a) => [a.id, a.artistName, a.startHHMM, a.stage]),
      venues: snapshot.venues.map((v) => [
        v.id,
        v.name,
        v.category,
        v.equivalenceGroup,
        v.isLive,
        v.physicalQueue,
        v.virtualQueue,
      ]),
      bookings: Object.values(snapshot.bookings)
        .filter((b) => b.crewId === crewId && b.status === 'CONFIRMED')
        .map((b) => [b.venueName, snapshot.sessions[b.sessionId]?.startHHMM]),
    });
    for (const model of orderCandidateModelsByCooldown(GEMINI_LIVE_MODELS).slice(0, 2)) {
      try {
        const res = await client.interactions.create(
          {
            model,
            input,
            generation_config: getGeminiGenerationConfigForModel(model),
            system_instruction: `Translate the latest festival request to a JSON object with ONLY explicitly changed constraints. No prose or actions. Use categories (array of food, drinks, toilet, entertainment, merch), venue (exact id for named place), experience (equivalenceGroup for named activity), artist (target id), origin (Main Stage, Side Stage, Pulse Stage, ENTRY_QR, PLAZA_CENTRAL), priority (price, walk or time), groupSize, budget (lei per person), buffer (minutes early), maxMinutes, availableFrom (festival minutes, add 1440 after midnight). Include entertainment for any timed experience. Omit unknowns. If refining, omit unchanged fields.`,
          },
          { timeout_ms: 22000, maxRetries: 0 },
        );
        const parsed = clean(
          JSON.parse((res.output_text ?? '').replace(/^```(json)?|```$/g, '').trim()),
          snapshot,
        );
        if (Object.keys(parsed).length) {
          change = parsed;
          modelUsed = model;
        }
        break;
      } catch (err) {
        const errName =
          typeof err === 'object' && err !== null && 'name' in err
            ? String((err as { name?: unknown }).name ?? '')
            : '';
        const isClientTimeout =
          errName === 'APIConnectionTimeoutError' || errName === 'RequestTimeoutError';
        const errClass = classifyUpstreamGeminiError(err);
        if (errClass.failoverEligible && !isClientTimeout) {
          recordModelCooldown(model, errClass.retryCooldownMs, repository);
        }
        continue;
      }
    }
  }
  const intent = { ...previous, ...change };
  if (change.categories) {
    if (!change.venue) delete intent.venue;
    if (!change.experience) delete intent.experience;
  }
  if (change.priority && !change.venue) delete intent.venue;

  const plan = guide(snapshot, crew, prefs, intent);
  const clarification = !!message && !Object.keys(change).length;
  const candidate = body.choiceKey
    ? plan.choices.find((c) => choiceKey(c) === body.choiceKey)
    : plan.choices[0];
  let valid = false;
  if (candidate && !clarification && (!body.choiceKey || body.activeId === (plan.pass?.id ?? null))) {
    const sandbox = new InMemoryCasFestivalRepository({ initialState: structuredClone(snapshot) });
    valid = true;
    for (const command of candidate.commands) {
      const result = await sandbox.executeCommand(command, now);
      if (!result.ok) {
        valid = false;
        break;
      }
    }
  }
  return {
    intent,
    modelUsed,
    fallbackUsed: modelUsed === 'local',
    clarification,
    choices: clarification ? [] : plan.choices,
    valid,
  };
}
