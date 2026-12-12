import { describe, expect, it } from 'vitest';
import { MOCK_LINEUP, toFestivalMinutes } from '@/data/mockLineup';
import {
  buildScheduleTimeline,
  computeFreeWindows,
  findOverlappingIds,
  formatFreeWindowHeader,
} from '@/lib/schedule';

describe('SetRoute Step 1 — Lineup Chronology, Conflict Detection & Free Windows', () => {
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

    const nova = MOCK_LINEUP.find((a) => a.id === 'nova-k-bassline');
    const travis = MOCK_LINEUP.find((a) => a.id === 'travis-wave');
    expect(nova).toMatchObject({
      stage: 'Side Stage',
      startHHMM: '18:45',
      endHHMM: '19:30',
    });
    expect(travis).toMatchObject({
      stage: 'Main Stage',
      startHHMM: '20:30',
      endHHMM: '21:45',
      isHeadliner: true,
    });
  });

  it('computes the exact 60 min Side Stage -> Main Stage free window for the anchor pair', () => {
    const nova = MOCK_LINEUP.find((a) => a.id === 'nova-k-bassline')!;
    const travis = MOCK_LINEUP.find((a) => a.id === 'travis-wave')!;

    const windows = computeFreeWindows([travis, nova]);
    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({
      startHHMM: '19:30',
      endHHMM: '20:30',
      durationMinutes: 60,
      fromStage: 'Side Stage',
      toStage: 'Main Stage',
    });
    expect(formatFreeWindowHeader(windows[0])).toBe(
      '19:30 – 20:30 • 60 min libere (Side Stage → Main Stage)',
    );
  });

  it('detects overlapping sets without dropping selections and skips gaps < 30 min', () => {
    const nova = MOCK_LINEUP.find((a) => a.id === 'nova-k-bassline')!; // 18:45–19:30 Side
    const kinetik = MOCK_LINEUP.find((a) => a.id === 'kinetik')!; // 19:00–19:50 Pulse (overlaps NOVA)
    const raven = MOCK_LINEUP.find((a) => a.id === 'raven-808')!; // 19:35–20:20 Side
    const travis = MOCK_LINEUP.find((a) => a.id === 'travis-wave')!; // 20:30–21:45 Main

    // Overlapping pair NOVA + KINETIK leaves 40 min before TRAVIS (19:50 -> 20:30)
    const overlaps = findOverlappingIds([nova, kinetik, travis]);
    expect(overlaps.has('nova-k-bassline')).toBe(true);
    expect(overlaps.has('kinetik')).toBe(true);
    expect(overlaps.has('travis-wave')).toBe(false);

    const { freeWindows } = buildScheduleTimeline([nova, kinetik, travis]);
    expect(freeWindows).toHaveLength(1);
    expect(freeWindows[0]).toMatchObject({
      startHHMM: '19:50',
      endHHMM: '20:30',
      durationMinutes: 40,
      fromStage: 'Pulse Stage',
      toStage: 'Main Stage',
    });

    // Tight schedule: NOVA (19:30) -> RAVEN (19:35–20:20) -> TRAVIS (20:30) has gaps of 5m and 10m (< 30m)
    const tightWindows = computeFreeWindows([nova, raven, travis]);
    expect(tightWindows).toHaveLength(0);
  });

  it('detects free windows across midnight (23:45 -> 00:15 = 30 min)', () => {
    const saint = MOCK_LINEUP.find((a) => a.id === 'saint-jade')!; // 22:45–23:45 Main
    const kobra = MOCK_LINEUP.find((a) => a.id === 'kobra-x')!; // 00:15–01:15 Main

    const windows = computeFreeWindows([saint, kobra]);
    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({
      startHHMM: '23:45',
      endHHMM: '00:15',
      durationMinutes: 30,
      fromStage: 'Main Stage',
      toStage: 'Main Stage',
    });
  });
});
