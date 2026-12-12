import type { ArtistSet, FestivalStage } from '@/data/mockLineup';
import { getStageWalkMinutes } from '@/utils/routeCalculator';

export interface FreeWindow {
  id: string;
  startHHMM: string;
  endHHMM: string;
  /** Target arrival HH:MM at next stage = nextConcertStart - bufferMinutes */
  targetArrivalHHMM: string;
  startMinutes: number;
  endMinutes: number;
  /** Raw gap between Concert A end and Concert B start */
  rawGapMinutes: number;
  /** Usable window budget W = (start2 - buffer) - end1 */
  usableBudgetMinutes: number;
  bufferMinutes: number;
  /** Direct walking duration from Stage A to Stage B */
  directStageWalkMinutes: number;
  /** Net free time left after subtracting buffer and direct stage-to-stage walk */
  netFreeAfterWalkMinutes: number;
  /** True when net free time after direct walk & buffer is < 10 min -> "Plimbare pe faleză" */
  isShortPromenadeGap: boolean;
  fromStage: FestivalStage;
  toStage: FestivalStage;
  fromArtist: string;
  toArtist: string;
}

export type ScheduleTimelineEntry =
  | { kind: 'concert'; set: ArtistSet; hasConflict: boolean }
  | { kind: 'free-window'; window: FreeWindow };

export const SHORT_PROMENADE_THRESHOLD_MINUTES = 10;

export function minutesToHHMM(festivalMinutes: number): string {
  const normalized = ((Math.round(festivalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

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
 * Computes every non-overlapping gap between consecutive selected concerts,
 * evaluating real usable budget W = (start2 - buffer) - end1 and direct walk time
 * between Stage A and Stage B so gaps with < 10 min net time trigger "Plimbare pe faleză".
 */
export function computeFreeWindows(
  selected: readonly ArtistSet[],
  concertBufferMinutes = 15,
): FreeWindow[] {
  const sorted = sortSetsChronologically(selected);
  if (sorted.length < 2) return [];

  const windows: FreeWindow[] = [];
  let activePrev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i];
    const rawGapMinutes = next.startMinutes - activePrev.endMinutes;

    if (rawGapMinutes > 0) {
      const targetArrivalMinutes = next.startMinutes - concertBufferMinutes;
      const usableBudgetMinutes = targetArrivalMinutes - activePrev.endMinutes;
      const directStageWalkMinutes = getStageWalkMinutes(
        activePrev.stage,
        next.stage,
      );
      const netFreeAfterWalkMinutes =
        usableBudgetMinutes - directStageWalkMinutes;
      const isShortPromenadeGap =
        netFreeAfterWalkMinutes < SHORT_PROMENADE_THRESHOLD_MINUTES;

      windows.push({
        id: `${activePrev.id}__${next.id}`,
        startHHMM: activePrev.endHHMM,
        endHHMM: next.startHHMM,
        targetArrivalHHMM: minutesToHHMM(targetArrivalMinutes),
        startMinutes: activePrev.endMinutes,
        endMinutes: next.startMinutes,
        rawGapMinutes,
        usableBudgetMinutes,
        bufferMinutes: concertBufferMinutes,
        directStageWalkMinutes,
        netFreeAfterWalkMinutes,
        isShortPromenadeGap,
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
 * Interleaves selected concerts and detected windows (both usable activity windows
 * and short "Plimbare pe faleză" promenade gaps) in chronological order.
 */
export function buildScheduleTimeline(
  selected: readonly ArtistSet[],
  concertBufferMinutes = 15,
): {
  entries: ScheduleTimelineEntry[];
  freeWindows: FreeWindow[];
  usableWindows: FreeWindow[];
  overlappingIds: Set<string>;
} {
  const sorted = sortSetsChronologically(selected);
  const overlappingIds = findOverlappingIds(sorted);
  const freeWindows = computeFreeWindows(sorted, concertBufferMinutes);
  const usableWindows = freeWindows.filter((w) => !w.isShortPromenadeGap);

  if (sorted.length === 0) {
    return { entries: [], freeWindows: [], usableWindows: [], overlappingIds };
  }

  const windowByNextId = new Map<string, FreeWindow>();
  for (const w of freeWindows) {
    const nextId = w.id.split('__')[1];
    if (nextId) {
      windowByNextId.set(nextId, w);
    }
  }

  const entries: ScheduleTimelineEntry[] = [];
  for (const set of sorted) {
    const precedingWindow = windowByNextId.get(set.id);
    if (precedingWindow) {
      entries.push({ kind: 'free-window', window: precedingWindow });
    }
    entries.push({
      kind: 'concert',
      set,
      hasConflict: overlappingIds.has(set.id),
    });
  }

  return { entries, freeWindows, usableWindows, overlappingIds };
}

export function formatArtistCountRo(count: number): string {
  if (count === 1) return '1 artist ales';
  return `${count} artiști aleși`;
}

export function formatFreeWindowHeader(window: FreeWindow): string {
  return `${window.startHHMM} – ${window.targetArrivalHHMM} • ${Math.max(0, window.usableBudgetMinutes)} min buget (${window.fromStage} → ${window.toStage})`;
}

export function getHourBucketLabel(startMinutes: number): string {
  const hour24 = Math.floor(startMinutes / 60) % 24;
  const label = `${String(hour24).padStart(2, '0')}:00`;
  if (startMinutes >= 1440 && hour24 === 0) {
    return '00:00 · După miezul nopții';
  }
  return label;
}
