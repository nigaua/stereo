import { describe, expect, it } from 'vitest';
import { MOCK_LINEUP, toFestivalMinutes } from '@/data/mockLineup';
import {
  buildScheduleTimeline,
  computeFreeWindows,
  findOverlappingIds,
} from '@/lib/schedule';

describe('SetRoute Schedule — Chronology, Buffer Budget W & Plimbare pe faleză', () => {
  it('orders post-midnight sets (00:00–03:00) strictly after 23:59 and includes mandatory anchors', () => {
    expect(MOCK_LINEUP.length).toBe(16);
    expect(MOCK_LINEUP[0].startMinutes).toBe(toFestivalMinutes('16:00'));
    expect(MOCK_LINEUP[0].startMinutes).toBe(960);

    const last = MOCK_LINEUP[MOCK_LINEUP.length - 1];
    expect(last.endHHMM).toBe('03:00');
    expect(last.endMinutes).toBe(1620);

    for (let i = 1; i < MOCK_LINEUP.length; i++) {
      expect(MOCK_LINEUP[i].startMinutes).toBeGreaterThanOrEqual(
        MOCK_LINEUP[i - 1].startMinutes,
      );
    }
  });

  it('computes usable budget W = (start2 - B) - end1 for the anchor pair (19:30 -> 20:30 with 15m buffer = 45m)', () => {
    const nova = MOCK_LINEUP.find((a) => a.id === 'nova-k-bassline')!;
    const travis = MOCK_LINEUP.find((a) => a.id === 'travis-wave')!;

    const windows = computeFreeWindows([travis, nova], 15);
    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({
      startHHMM: '19:30',
      endHHMM: '20:30',
      targetArrivalHHMM: '20:15',
      rawGapMinutes: 60,
      usableBudgetMinutes: 45,
      bufferMinutes: 15,
      isShortPromenadeGap: false,
      fromStage: 'Side Stage',
      toStage: 'Main Stage',
    });
  });

  it('flags short gaps (< 10 min net after buffer & direct stage walk) as Plimbare pe faleză', () => {
    const nova = MOCK_LINEUP.find((a) => a.id === 'nova-k-bassline')!; // 18:45–19:30 Side
    const raven = MOCK_LINEUP.find((a) => a.id === 'raven-808')!; // 19:35–20:20 Side
    const travis = MOCK_LINEUP.find((a) => a.id === 'travis-wave')!; // 20:30–21:45 Main

    // Gaps are 5m and 10m; with 15m buffer both are clearly short promenade gaps
    const windows = computeFreeWindows([nova, raven, travis], 15);
    expect(windows).toHaveLength(2);
    expect(windows.every((w) => w.isShortPromenadeGap)).toBe(true);
  });

  it('handles overlapping selections without creating spurious windows inside overlaps', () => {
    const nova = MOCK_LINEUP.find((a) => a.id === 'nova-k-bassline')!; // 18:45–19:30 Side
    const kinetik = MOCK_LINEUP.find((a) => a.id === 'kinetik')!; // 19:00–19:50 Pulse
    const travis = MOCK_LINEUP.find((a) => a.id === 'travis-wave')!; // 20:30–21:45 Main

    const overlaps = findOverlappingIds([nova, kinetik, travis]);
    expect(overlaps.has('nova-k-bassline')).toBe(true);
    expect(overlaps.has('kinetik')).toBe(true);
    expect(overlaps.has('travis-wave')).toBe(false);

    const { freeWindows } = buildScheduleTimeline([nova, kinetik, travis], 15);
    expect(freeWindows).toHaveLength(1);
    expect(freeWindows[0]).toMatchObject({
      startHHMM: '19:50',
      endHHMM: '20:30',
      targetArrivalHHMM: '20:15',
      usableBudgetMinutes: 25,
      fromStage: 'Pulse Stage',
      toStage: 'Main Stage',
    });
  });
});
