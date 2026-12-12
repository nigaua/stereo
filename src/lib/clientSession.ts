const CLIENT_ID_KEY = 'setroute_client_id_v2';
const SELECTED_ARTISTS_KEY = 'setroute_session_selected_artists_v2';
const GROUP_SIZE_KEY = 'setroute_session_group_size_v2';
const BUFFER_MIN_KEY = 'setroute_session_buffer_min_v2';
const DISMISSED_OFFERS_KEY = 'setroute_session_dismissed_offers_v2';

/**
 * Non-HTTPS LAN compatible unique client ID generator.
 * NEVER calls bare crypto.randomUUID() (which throws TypeError over plain http://192.168.x.x on mobile).
 */
export function generateSafeClientId(): string {
  const bytes = new Uint8Array(10);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `cli_${hex}`;
}

export interface InitialClientSession {
  clientId: string;
  isFreshScan: boolean;
}

/**
 * Initializes or restores this browser tab's isolated clientId in sessionStorage (NEVER localStorage).
 * If loaded with ?fresh=1 (from scanning the Client QR code), mints a brand-new unique clientId,
 * clears prior tab session data, and strips ?fresh=1 via history.replaceState so accidental
 * pull-to-refresh preserves the active session while scanning the QR again starts a brand-new client.
 */
export function initOrRestoreClientSession(): InitialClientSession {
  if (typeof window === 'undefined') {
    return { clientId: generateSafeClientId(), isFreshScan: false };
  }

  const params = new URLSearchParams(window.location.search);
  const isFresh = params.get('fresh') === '1';

  if (isFresh) {
    const freshId = generateSafeClientId();
    try {
      window.sessionStorage.removeItem(SELECTED_ARTISTS_KEY);
      window.sessionStorage.removeItem(GROUP_SIZE_KEY);
      window.sessionStorage.removeItem(BUFFER_MIN_KEY);
      window.sessionStorage.removeItem(DISMISSED_OFFERS_KEY);
      window.sessionStorage.setItem(CLIENT_ID_KEY, freshId);
    } catch {
      // Ignore storage access errors in strict private modes
    }
    try {
      const cleanPath = window.location.pathname || '/app';
      window.history.replaceState({}, '', cleanPath);
    } catch {
      // Ignore history API errors
    }
    return { clientId: freshId, isFreshScan: true };
  }

  try {
    const existing = window.sessionStorage.getItem(CLIENT_ID_KEY);
    if (existing && existing.trim().length > 0) {
      return { clientId: existing.trim(), isFreshScan: false };
    }
    const created = generateSafeClientId();
    window.sessionStorage.setItem(CLIENT_ID_KEY, created);
    return { clientId: created, isFreshScan: false };
  } catch {
    return { clientId: generateSafeClientId(), isFreshScan: false };
  }
}

export function loadSessionSelectedArtistIds(validIds: ReadonlySet<string>): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(SELECTED_ARTISTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (id): id is string => typeof id === 'string' && validIds.has(id),
    );
  } catch {
    return [];
  }
}

export function saveSessionSelectedArtistIds(ids: readonly string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SELECTED_ARTISTS_KEY, JSON.stringify(ids));
  } catch {
    // Ignore
  }
}

export function loadSessionNumber(
  kind: 'groupSize' | 'bufferMin',
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof window === 'undefined') return fallback;
  const key = kind === 'groupSize' ? GROUP_SIZE_KEY : BUFFER_MIN_KEY;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      return Math.round(parsed);
    }
  } catch {
    // Ignore
  }
  return fallback;
}

export function saveSessionNumber(
  kind: 'groupSize' | 'bufferMin',
  value: number,
): void {
  if (typeof window === 'undefined') return;
  const key = kind === 'groupSize' ? GROUP_SIZE_KEY : BUFFER_MIN_KEY;
  try {
    window.sessionStorage.setItem(key, String(value));
  } catch {
    // Ignore
  }
}

export function loadDismissedOfferIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_OFFERS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveDismissedOfferIds(ids: readonly string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DISMISSED_OFFERS_KEY, JSON.stringify(ids));
  } catch {
    // Ignore
  }
}
