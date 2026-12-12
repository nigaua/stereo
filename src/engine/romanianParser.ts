import { formatHHMM, parseHHMM } from '@/data/festivalMapGeo';
import type { FestivalState, ParsedItineraryIntent } from '@/types/festival';

const NUMBER_WORDS: Array<[RegExp, number]> = [
  [/\b(opt|8)\b/i, 8],
  [/\b(sapte|șapte|7)\b/i, 7],
  [/\b(sase|șase|6)\b/i, 6],
  [/\b(cinci|5)\b/i, 5],
  [/\b(patru|4)\b/i, 4],
  [/\b(trei|3)\b/i, 3],
  [/\b(doi|doua|două|2)\b/i, 2],
  [/\b(unul|una|singur|1)\b/i, 1],
];

/**
 * Deterministic Romanian & English natural-language parser for festival plans.
 * Provides instant client-side extraction and acts as a zero-failure fallback
 * when offline or when `/api/parse-plan` times out.
 */
export function parseRomanianItineraryFallback(
  rawText: string,
  state: FestivalState,
): ParsedItineraryIntent {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  let groupSize: number | undefined;
  const explicitGroupMatch = lower.match(
    /(?:suntem|grup\s+de|gasca\s+de|gașcă\s+de|pentru|vrem)\s+(opt|sapte|șapte|sase|șase|cinci|patru|trei|doi|doua|două|\d+)/i,
  );
  if (explicitGroupMatch) {
    const token = explicitGroupMatch[1];
    if (/^\d+$/.test(token)) {
      groupSize = Math.min(12, Math.max(1, Number(token)));
    } else {
      for (const [rx, val] of NUMBER_WORDS) {
        if (rx.test(token)) {
          groupSize = val;
          break;
        }
      }
    }
  } else {
    const persMatch = lower.match(/\b(\d+)\s*(?:persoane|oameni|prieteni|ins|inși)\b/i);
    if (persMatch) {
      groupSize = Math.min(12, Math.max(1, Number(persMatch[1])));
    } else {
      for (const [rx, val] of NUMBER_WORDS) {
        if (rx.test(lower) && !lower.includes(`${val} min`)) {
          groupSize = val;
          break;
        }
      }
    }
  }

  // Current zone detection
  let currentZoneId: string | undefined;
  if (/\b(side|promenad|solaris)\b/i.test(lower)) {
    currentZoneId = 'solaris-side';
  } else if (/\b(plaza|centru|central)\b/i.test(lower)) {
    currentZoneId = 'central-plaza';
  } else if (/\b(brew|berar|berărie|beer)\b/i.test(lower)) {
    currentZoneId = 'coast-brewhouse';
  }

  const stayUntilShowEnd =
    /\b(pana la final|până la final|dupa ce se termina|după ce se termină|finalul)\b/i.test(
      lower,
    );

  // Buffer before next concert (e.g. "cu 15 minute înainte")
  let arrivalBufferMinutes: number | undefined;
  const bufferMatch = lower.match(/cu\s+(\d{1,2})\s*(?:min|minute)\s*(?:inainte|înainte)/i);
  if (bufferMatch) {
    arrivalBufferMinutes = Number(bufferMatch[1]);
  }

  // Next show matching by time or stage name
  let nextShowId: string | undefined;
  const timeMatches = [...lower.matchAll(/\b(\d{1,2}:\d{2})\b/g)].map((m) => m[1]);
  for (const hhmm of timeMatches) {
    const mins = parseHHMM(hhmm);
    const matchingShow = state.shows.find(
      (s) => Math.abs(s.startMinutes + s.delayMinutes - mins) <= 5,
    );
    if (matchingShow) {
      nextShowId = matchingShow.id;
      break;
    }
  }
  if (!nextShowId) {
    if (/\b(main|arena|nebula|concertul mare|headliner)\b/i.test(lower)) {
      nextShowId = state.shows.find((s) => s.stageZoneId === 'nebula-arena')?.id;
    } else if (/\b(brew|balkan)\b/i.test(lower)) {
      nextShowId = state.shows.find((s) => s.stageZoneId === 'coast-brewhouse')?.id;
    }
  }

  // Free from time
  let freeFromMinutes: number | undefined;
  if (stayUntilShowEnd && currentZoneId) {
    const currentShow = state.shows.find((s) => s.stageZoneId === currentZoneId);
    if (currentShow) {
      freeFromMinutes = currentShow.endMinutes + currentShow.delayMinutes;
    }
  } else if (timeMatches.length > 0 && !nextShowId) {
    freeFromMinutes = parseHHMM(timeMatches[0]);
  }

  // Category & specific venue preference
  let preferredCategory: ParsedItineraryIntent['preferredCategory'];
  let specificVenueId: string | undefined;

  if (/\b(video|videoclip|booth|stand|filmam|filmăm)\b/i.test(lower)) {
    preferredCategory = 'booth';
  } else if (/\b(mancare|mâncare|mancam|mâncăm|restaurant|burger|seafood|masa|masă|foame)\b/i.test(lower)) {
    preferredCategory = 'restaurant';
    if (/\bburger\b/i.test(lower)) specificVenueId = 'venue-ember-burgers';
    if (/\b(seafood|marina|peste|pește|terasa|terasă)\b/i.test(lower)) {
      specificVenueId = 'venue-marina-seafood';
    }
  } else if (/\b(roata|roată|wheel|panoram|dome|aura|atractie|atracție)\b/i.test(lower)) {
    preferredCategory = 'attraction';
    if (/\b(roata|roată|wheel)\b/i.test(lower)) specificVenueId = 'venue-horizon-wheel';
    if (/\b(dome|aura)\b/i.test(lower)) specificVenueId = 'venue-aura-dome';
  }

  const flexibleForEarlierMove = /\b(mai devreme|flexibil|oricand|oricând)\b/i.test(lower)
    ? true
    : undefined;

  const parts: string[] = [];
  if (groupSize) parts.push(`${groupSize} pers.`);
  if (currentZoneId) {
    const z = state.zones.find((item) => item.id === currentZoneId);
    if (z) parts.push(`din ${z.shortName}`);
  }
  if (freeFromMinutes) parts.push(`liberi de la ${formatHHMM(freeFromMinutes)}`);
  if (preferredCategory && preferredCategory !== 'all') parts.push(`categorie: ${preferredCategory}`);
  if (nextShowId) {
    const sh = state.shows.find((s) => s.id === nextShowId);
    if (sh) parts.push(`țintă: ${sh.artist} (${formatHHMM(sh.startMinutes + sh.delayMinutes)})`);
  }
  if (arrivalBufferMinutes !== undefined) parts.push(`buffer ${arrivalBufferMinutes}m`);

  return {
    groupSize,
    currentZoneId,
    stayUntilShowEnd: stayUntilShowEnd || undefined,
    freeFromMinutes,
    nextShowId,
    arrivalBufferMinutes,
    preferredCategory,
    specificVenueId,
    flexibleForEarlierMove,
    confidence: 'fallback',
    extractedSummary:
      parts.length > 0 ? `Extras: ${parts.join(' · ')}` : 'Ajustează câmpurile de mai jos.',
  };
}
