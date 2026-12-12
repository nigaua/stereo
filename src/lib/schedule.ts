import type { ArtistSet, FestivalStage } from '@/data/mockLineup';

export interface FreeWindow {
  id: string;
  startHHMM: string;
  endHHMM: string;
  startMinutes: number;
  endMinutes: number;
  durationMinutes: number;
  fromStage: FestivalStage;
  toStage: FestivalStage;
  fromArtist: string;
  toArtist: string;
}

export type ScheduleTimelineEntry =
  | { kind: 'concert'; set: ArtistSet; hasConflict: boolean }
  | { kind: 'free-window'; window: FreeWindow };

export const MIN_FREE_WINDOW_MINUTES = 30;

export function sortSetsChronologically(sets: readonly ArtistSet[]): ArtistSet[] {
  return [...sets].sort(
    (a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes,
  );
}

/**
 * Returns the set of artist IDs that overlap in time with at least one other selected artist.
 * Touching boundaries (e.g. 18:45 end and 18:45 start) do NOT count as overlaps.
 */
export function findOverlappingIds(selected: readonly ArtistSet[]): Set<string> {
  const overlapping = new Set<string>();
  const sorted = sortSetsChronologically(selected);

  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i];
      const b = sorted[j];
      if (b.startMinutes < a.endMinutes && a.startMinutes < b.endMinutes) {
        overlapping.add(a.id);
        overlapping.add(b.id);
      } else if (b.startMinutes >= a.endMinutes) {
        break;
      }
    }
  }

  return overlapping;
}

/**
 * Computes all free windows (>= 30 minutes) between consecutive selected concerts,
 * handling overlapping selections gracefully by tracking the latest-ending concert.
 */
export function computeFreeWindows(
  selected: readonly ArtistSet[],
  minGapMinutes = MIN_FREE_WINDOW_MINUTES,
): FreeWindow[] {
  const sorted = sortSetsChronologically(selected);
  if (sorted.length < 2) return [];

  const windows: FreeWindow[] = [];
  let activePrev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i];
    const gap = next.startMinutes - activePrev.endMinutes;

    if (gap >= minGapMinutes) {
      windows.push({
        id: `${activePrev.id}__${next.id}`,
        startHHMM: activePrev.endHHMM,
        endHHMM: next.startHHMM,
        startMinutes: activePrev.endMinutes,
        endMinutes: next.startMinutes,
        durationMinutes: gap,
        fromStage: activePrev.stage,
        toStage: next.stage,
        fromArtist: activePrev.artistName,
        toArtist: next.artistName,
      });
    }

    if (next.endMinutes >= activePrev.endMinutes) {
      activePrev = next;
    }
  }

  return windows;
}

/**
 * Interleaves selected concerts and detected free windows (>= 30 min) in strict
 * chronological order from 16:00 to 03:00.
 */
export function buildScheduleTimeline(
  selected: readonly ArtistSet[],
): {
  entries: ScheduleTimelineEntry[];
  freeWindows: FreeWindow[];
  overlappingIds: Set<string>;
} {
  const sorted = sortSetsChronologically(selected);
  const overlappingIds = findOverlappingIds(sorted);
  const freeWindows = computeFreeWindows(sorted);

  if (sorted.length === 0) {
    return { entries: [], freeWindows: [], overlappingIds };
  }

  const windowByNextStartKey = new Map<string, FreeWindow>();
  for (const w of freeWindows) {
    const nextId = w.id.split('__')[1];
    if (nextId) {
      windowByNextStartKey.set(nextId, w);
    }
  }

  const entries: ScheduleTimelineEntry[] = [];
  for (const set of sorted) {
    const precedingWindow = windowByNextStartKey.get(set.id);
    if (precedingWindow) {
      entries.push({ kind: 'free-window', window: precedingWindow });
    }
    entries.push({
      kind: 'concert',
      set,
      hasConflict: overlappingIds.has(set.id),
    });
  }

  return { entries, freeWindows, overlappingIds };
}

export function formatArtistCountRo(count: number): string {
  if (count === 1) return '1 artist ales';
  return `${count} artiști aleși`;
}

export function formatFreeWindowHeader(window: FreeWindow): string {
  return `${window.startHHMM} – ${window.endHHMM} • ${window.durationMinutes} min libere (${window.fromStage} → ${window.toStage})`;
}

export function getHourBucketLabel(startMinutes: number): string {
  const hour24 = Math.floor(startMinutes / 60) % 24;
  const label = `${String(hour24).padStart(2, '0')}:00`;
  if (startMinutes >= 1440 && hour24 === 0) {
    return '00:00 · După miezul nopții';
  }
  return label;
}
