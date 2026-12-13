import {
  MOCK_LINEUP,
  type ArtistSet,
  type FestivalStage,
} from '../../data/mockLineup.js';
import { formatFestivalMinutes } from '../../data/mockVenues.js';
import type {
  BookingPass,
  EffectiveArtistSet,
  FestivalClockState,
  FestivalKpiSummary,
  SessionSlot,
  StageSetOverride,
  VerifiedCheckIn,
} from './types.js';

export const FESTIVAL_START_MIN = 960; // 16:00
export const FESTIVAL_END_MIN = 1620; // 03:00 (+1 day)
export const PRIME_TIME_DEFAULT_MIN = 1145; // 19:05

export const SAFE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomBytes(count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < count; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

export function generateCoreId(prefix: string): string {
  const bytes = randomBytes(8);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}_${hex}`;
}

export function mintUniqueBookingPassCode(
  passPrefix: string,
  issuedPassCodes: string[],
): string {
  const used = new Set(issuedPassCodes.map((c) => c.toUpperCase()));
  const cleanPrefix = passPrefix.replace(/[^A-Z0-9]/gi, '').toUpperCase() || 'PAS';
  const alphaLen = SAFE_CODE_ALPHABET.length;

  for (let attempt = 0; attempt < 5000; attempt++) {
    const bytes = randomBytes(4);
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += SAFE_CODE_ALPHABET[bytes[i] % alphaLen];
    }
    const full = `SR-${cleanPrefix}-${suffix}`;
    if (!used.has(full) && !used.has(suffix)) {
      issuedPassCodes.push(full);
      return full;
    }
  }

  const bytes = randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += SAFE_CODE_ALPHABET[bytes[i] % alphaLen];
  }
  const fallback = `SR-${cleanPrefix}-${suffix}`;
  issuedPassCodes.push(fallback);
  return fallback;
}

export function mintUniqueCrewJoinCode(issuedJoinCodes: string[]): string {
  const used = new Set(issuedJoinCodes.map((c) => c.toUpperCase()));
  const alphaLen = SAFE_CODE_ALPHABET.length;

  for (let attempt = 0; attempt < 3000; attempt++) {
    const bytes = randomBytes(2);
    const code = `NIB-${SAFE_CODE_ALPHABET[bytes[0] % alphaLen]}${SAFE_CODE_ALPHABET[bytes[1] % alphaLen]}`;
    if (!used.has(code)) {
      issuedJoinCodes.push(code);
      return code;
    }
  }

  const bytes = randomBytes(4);
  let tail = '';
  for (let i = 0; i < 4; i++) {
    tail += SAFE_CODE_ALPHABET[bytes[i] % alphaLen];
  }
  const fallback = `NIB-${tail}`;
  issuedJoinCodes.push(fallback);
  return fallback;
}

/**
 * Extracts Europe/Bucharest wall-clock hours, minutes, and seconds for a given epoch timestamp.
 * Returns chronological festival minutes if inside 16:00 – 03:00, or null when outside festival hours.
 */
export function getBucharestFestivalMinutes(nowMs: number): {
  inFestivalHours: boolean;
  festivalMinutes: number;
  rawHHMM: string;
} {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Bucharest',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(new Date(nowMs));
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '19') % 24;
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '5');
    const s = Number(parts.find((p) => p.type === 'second')?.value ?? '0');
    const rawHHMM = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

    if (h >= 16 && h <= 23) {
      return {
        inFestivalHours: true,
        festivalMinutes: h * 60 + m + s / 60,
        rawHHMM,
      };
    }
    if (h >= 0 && h < 3) {
      return {
        inFestivalHours: true,
        festivalMinutes: (h + 24) * 60 + m + s / 60,
        rawHHMM,
      };
    }
    if (h === 3 && m === 0 && s === 0) {
      return {
        inFestivalHours: true,
        festivalMinutes: FESTIVAL_END_MIN,
        rawHHMM,
      };
    }
    return {
      inFestivalHours: false,
      festivalMinutes: PRIME_TIME_DEFAULT_MIN,
      rawHHMM,
    };
  } catch {
    return {
      inFestivalHours: false,
      festivalMinutes: PRIME_TIME_DEFAULT_MIN,
      rawHHMM: '19:05',
    };
  }
}

/**
 * Initializes the default festival clock:
 * - During live festival hours in Bucharest (16:00 – 02:30), uses WALL_CLOCK mode.
 * - Outside festival hours (daytime/morning demo or late wrap-up), anchors to 19:05 prime-time ticking 1:1 with real seconds.
 */
export function createDefaultFestivalClock(
  nowMs: number,
  forceAnchorMin?: number,
): FestivalClockState {
  if (typeof forceAnchorMin === 'number') {
    return {
      mode: 'FESTIVAL_ANCHOR',
      anchorFestivalMinutes: Math.max(
        FESTIVAL_START_MIN,
        Math.min(FESTIVAL_END_MIN, forceAnchorMin),
      ),
      anchorWallMs: nowMs,
    };
  }

  const bucharest = getBucharestFestivalMinutes(nowMs);
  if (bucharest.inFestivalHours && bucharest.festivalMinutes <= 1590) {
    return {
      mode: 'WALL_CLOCK',
      anchorFestivalMinutes: Math.floor(bucharest.festivalMinutes),
      anchorWallMs: nowMs,
    };
  }

  return {
    mode: 'FESTIVAL_ANCHOR',
    anchorFestivalMinutes: PRIME_TIME_DEFAULT_MIN,
    anchorWallMs: nowMs,
  };
}

function computeExactWrappedFestivalMinutes(
  clock: FestivalClockState,
  nowMs: number,
): number {
  if (clock.mode === 'WALL_CLOCK') {
    const bucharest = getBucharestFestivalMinutes(nowMs);
    if (bucharest.inFestivalHours) {
      return Math.max(
        FESTIVAL_START_MIN,
        Math.min(FESTIVAL_END_MIN, bucharest.festivalMinutes),
      );
    }
  }

  const elapsedMinutes = Math.max(0, (nowMs - clock.anchorWallMs) / 60_000);
  const raw = clock.anchorFestivalMinutes + elapsedMinutes;
  if (raw > FESTIVAL_END_MIN) {
    // Wrap gently inside festival range so long-running dev servers never stall past 03:00
    const span = FESTIVAL_END_MIN - FESTIVAL_START_MIN;
    return FESTIVAL_START_MIN + ((raw - FESTIVAL_START_MIN) % span);
  }
  return Math.max(FESTIVAL_START_MIN, raw);
}

/**
 * Computes monotonic current festival minutes (960..1620) at `nowMs`.
 */
export function computeEffectiveFestivalMinutes(
  clock: FestivalClockState,
  nowMs: number,
): number {
  return Math.floor(computeExactWrappedFestivalMinutes(clock, nowMs));
}

export function computeEffectiveFestivalSeconds(
  clock: FestivalClockState,
  nowMs: number,
): { minutes: number; seconds: number; hhmm: string; hhmmss: string } {
  const exactMin = computeExactWrappedFestivalMinutes(clock, nowMs);
  const wholeMinutes = Math.floor(exactMin);
  const seconds = Math.floor((exactMin - wholeMinutes) * 60) % 60;
  const hhmm = formatFestivalMinutes(wholeMinutes);
  const hhmmss = `${hhmm}:${String(seconds).padStart(2, '0')}`;
  return { minutes: wholeMinutes, seconds, hhmm, hhmmss };
}

/**
 * Derives effective lineup dynamically from MOCK_LINEUP + stageOverrides
 * (supporting both stage-wide delays like Side Stage +15m and individual set moves like TRAVIS WAVE -> 20:15).
 */
export function computeEffectiveLineup(
  stageOverrides: Record<string, StageSetOverride>,
  baseLineup: readonly ArtistSet[] = MOCK_LINEUP,
): EffectiveArtistSet[] {
  const stageDelayMap = new Map<FestivalStage, StageSetOverride>();
  const setOverrideMap = new Map<string, StageSetOverride>();

  for (const ov of Object.values(stageOverrides)) {
    if (ov.kind === 'STAGE_DELAY' && ov.stage) {
      stageDelayMap.set(ov.stage, ov);
    } else if (ov.kind === 'SET_TIME' && ov.setId) {
      setOverrideMap.set(ov.setId, ov);
    }
  }

  return baseLineup
    .map((base) => {
      const stageOv = stageDelayMap.get(base.stage);
      const setOv = setOverrideMap.get(base.id);
      const stageDelay = stageOv?.delayMinutes ?? 0;

      let startMinutes = base.startMinutes + stageDelay;
      let endMinutes = base.endMinutes + stageDelay;
      let noteParts: string[] = [];

      if (stageDelay !== 0) {
        const sign = stageDelay > 0 ? `+${stageDelay}` : `${stageDelay}`;
        noteParts.push(`${base.stage} ${sign}m`);
      }

      if (setOv) {
        const duration = base.endMinutes - base.startMinutes;
        if (typeof setOv.startMinutes === 'number') {
          startMinutes = setOv.startMinutes;
          endMinutes =
            typeof setOv.endMinutes === 'number'
              ? setOv.endMinutes
              : setOv.startMinutes + duration;
        } else if (typeof setOv.delayMinutes === 'number') {
          startMinutes += setOv.delayMinutes;
          endMinutes += setOv.delayMinutes;
        }
        if (setOv.noteRo) {
          noteParts.push(setOv.noteRo);
        } else if (startMinutes !== base.startMinutes) {
          noteParts.push(`Mutat la ${formatFestivalMinutes(startMinutes)}`);
        }
      }

      startMinutes = Math.max(
        FESTIVAL_START_MIN,
        Math.min(FESTIVAL_END_MIN - 5, Math.round(startMinutes)),
      );
      endMinutes = Math.max(
        startMinutes + 5,
        Math.min(FESTIVAL_END_MIN + 60, Math.round(endMinutes)),
      );

      const appliedDelayMinutes = startMinutes - base.startMinutes;
      const isOverridden =
        startMinutes !== base.startMinutes || endMinutes !== base.endMinutes;

      return {
        ...base,
        startMinutes,
        endMinutes,
        startHHMM: formatFestivalMinutes(startMinutes),
        endHHMM: formatFestivalMinutes(endMinutes),
        baseStartMinutes: base.startMinutes,
        baseEndMinutes: base.endMinutes,
        appliedDelayMinutes,
        isOverridden,
        overrideNoteRo: noteParts.length > 0 ? noteParts.join(' · ') : null,
      };
    })
    .sort(
      (a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes,
    );
}

/**
 * Computes strictly separated operational KPIs across the festival snapshot:
 * - Booked seats vs. verified arrived headcount (never conflated!)
 * - Walk-in direct seats vs. dynamic swap recovered seats (walk-ins never counted as swap recoveries!)
 */
export function computeFestivalKpiSummary(params: {
  sessions: Record<string, SessionSlot>;
  bookings: Record<string, BookingPass>;
  checkIns: Record<string, VerifiedCheckIn>;
  duplicateScansBlockedCount: number;
}): FestivalKpiSummary {
  const { sessions, bookings, checkIns, duplicateScansBlockedCount } = params;

  let totalBookedSeats = 0;
  let recoveredByDynamicSwapSeats = 0;
  let directStandbyMatchedSeats = 0;

  for (const bk of Object.values(bookings)) {
    if (bk.status === 'CONFIRMED' || bk.status === 'CHECKED_IN') {
      totalBookedSeats += bk.partySize;
      if (bk.source === 'DYNAMIC_SWAP') {
        recoveredByDynamicSwapSeats += bk.partySize;
      } else if (bk.source === 'DIRECT_STANDBY') {
        directStandbyMatchedSeats += bk.partySize;
      }
    }
  }

  let walkInDirectSeats = 0;
  for (const sess of Object.values(sessions)) {
    walkInDirectSeats += Math.max(0, sess.walkInSpotsTaken);
  }

  let verifiedArrivedHeadcount = 0;
  for (const ci of Object.values(checkIns)) {
    verifiedArrivedHeadcount += ci.verifiedArrivedCount;
  }

  return {
    totalBookedSeats,
    verifiedArrivedHeadcount,
    walkInDirectSeats,
    recoveredByDynamicSwapSeats,
    directStandbyMatchedSeats,
    duplicateScansBlocked: duplicateScansBlockedCount,
  };
}
