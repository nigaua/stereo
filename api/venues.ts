import { Redis } from '@upstash/redis';
import {
  createColdStartVenues,
  type LiveVenue,
  type LiveVenuesSnapshot,
  type VenuePatchPayload,
} from '../src/data/mockVenues.js';
import {
  applyQueueJoin,
  applyQueueLeave,
  applyVenuePatch,
  buildOrderedVenuesFromHash,
  parseStoredVenue,
} from '../src/lib/liveVenuesStore.js';

const VENUES_HASH_KEY = 'setroute:venues:v1';
const VERSION_FIELD = '_version';

let cachedRedis: Redis | null = null;

function getRedisClient(): Redis | null {
  if (cachedRedis) return cachedRedis;

  const url =
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    process.env.REDIS_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    process.env.REDIS_REST_API_TOKEN;

  if (!url || !token) {
    return null;
  }

  cachedRedis = new Redis({ url, token });
  return cachedRedis;
}

function jsonResponse(
  status: number,
  payload: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-SetRoute-Realtime': 'poll',
      ...extraHeaders,
    },
  });
}

function parseVersion(raw: unknown): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 1 ? Math.floor(num) : 1;
}

function snapshotFromHash(
  rawHash: Record<string, unknown> | null,
  nowMs = Date.now(),
): LiveVenuesSnapshot {
  return {
    version: parseVersion(rawHash?.[VERSION_FIELD]),
    serverNowMs: nowMs,
    venues: buildOrderedVenuesFromHash(rawHash, nowMs),
  };
}

async function seedIfEmpty(
  redis: Redis,
  nowMs = Date.now(),
): Promise<Record<string, unknown>> {
  const existing = await redis.hgetall<Record<string, unknown>>(VENUES_HASH_KEY);
  if (existing && Object.keys(existing).length > 1) {
    return existing;
  }

  const defaults = createColdStartVenues(nowMs);
  const pipeline = redis.pipeline();
  pipeline.hsetnx(VENUES_HASH_KEY, VERSION_FIELD, 1);
  for (const venue of defaults) {
    pipeline.hsetnx(VENUES_HASH_KEY, venue.id, venue);
  }
  pipeline.hgetall(VENUES_HASH_KEY);
  const results = await pipeline.exec();
  const seeded = results[results.length - 1] as Record<string, unknown> | null;
  if (seeded && Object.keys(seeded).length > 0) {
    return seeded;
  }

  const fallbackHash: Record<string, unknown> = { [VERSION_FIELD]: 1 };
  for (const venue of defaults) {
    fallbackHash[venue.id] = venue;
  }
  return fallbackHash;
}

async function getLiveVenueOrNull(
  redis: Redis,
  venueId: string,
): Promise<LiveVenue | null> {
  const raw = await redis.hget(VENUES_HASH_KEY, venueId);
  const parsed = parseStoredVenue(raw);
  if (parsed) return parsed;

  const seeded = await seedIfEmpty(redis);
  return parseStoredVenue(seeded[venueId]);
}

async function persistUpdatedVenue(
  redis: Redis,
  updated: LiveVenue,
  nowMs = Date.now(),
): Promise<{ venue: LiveVenue; snapshot: LiveVenuesSnapshot }> {
  const pipeline = redis.pipeline();
  pipeline.hset(VENUES_HASH_KEY, { [updated.id]: updated });
  pipeline.hincrby(VENUES_HASH_KEY, VERSION_FIELD, 1);
  pipeline.hgetall(VENUES_HASH_KEY);
  const results = await pipeline.exec();
  const nextVersion = parseVersion(results[1]);
  const rawHash = (results[2] as Record<string, unknown> | null) ?? null;

  const snapshot: LiveVenuesSnapshot = {
    version: nextVersion,
    serverNowMs: nowMs,
    venues: buildOrderedVenuesFromHash(rawHash, nowMs),
  };

  return { venue: updated, snapshot };
}

async function resetAllVenues(
  redis: Redis,
  nowMs = Date.now(),
): Promise<LiveVenuesSnapshot> {
  const defaults = createColdStartVenues(nowMs);
  const fields: Record<string, LiveVenue> = {};
  for (const venue of defaults) {
    fields[venue.id] = venue;
  }

  const pipeline = redis.pipeline();
  pipeline.hset(VENUES_HASH_KEY, fields);
  pipeline.hincrby(VENUES_HASH_KEY, VERSION_FIELD, 1);
  const results = await pipeline.exec();
  const nextVersion = parseVersion(results[1]);

  return {
    version: nextVersion,
    serverNowMs: nowMs,
    venues: defaults,
  };
}

function parseRoute(request: Request): {
  action: string | null;
  venueId: string | null;
} {
  const url = new URL(request.url);
  let action = url.searchParams.get('action');
  let venueId = url.searchParams.get('id');

  if (!action && !venueId) {
    const pathname = url.pathname.replace(/\/+$/, '');
    if (pathname === '/api/venues/stream') {
      action = 'stream';
    } else if (pathname === '/api/venues/reset-all') {
      action = 'reset-all';
    } else {
      const queueMatch =
        /^\/api\/venues\/([^/]+)\/(join-queue|leave-queue)$/.exec(pathname);
      if (queueMatch) {
        venueId = decodeURIComponent(queueMatch[1]);
        action = queueMatch[2];
      } else {
        const idMatch = /^\/api\/venues\/([^/]+)$/.exec(pathname);
        if (idMatch) {
          venueId = decodeURIComponent(idMatch[1]);
        }
      }
    }
  } else if (venueId) {
    try {
      venueId = decodeURIComponent(venueId);
    } catch {
      // Keep raw venueId if already decoded
    }
  }

  return { action, venueId };
}

async function readJsonBody(
  request: Request,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false }> {
  const raw = (await request.text()).trim();
  if (!raw) {
    return { ok: true, body: {} };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false };
  }
}

function missingRedisResponse(): Response {
  console.error(
    '[api/venues] Upstash Redis credentials are not configured in environment variables.',
  );
  return jsonResponse(503, {
    error:
      'Baza de date live (Upstash Redis) nu este conectată încă pe acest deployment.',
  });
}

export async function GET(request: Request): Promise<Response> {
  const { action, venueId } = parseRoute(request);

  if (action === 'stream') {
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
        'X-SetRoute-Realtime': 'poll',
      },
    });
  }

  if (action || venueId) {
    return jsonResponse(404, { error: 'Endpoint necunoscut.' });
  }

  const redis = getRedisClient();
  if (!redis) return missingRedisResponse();

  try {
    const rawHash = await seedIfEmpty(redis);
    return jsonResponse(200, snapshotFromHash(rawHash));
  } catch (error) {
    console.error('[api/venues] GET failed:', error);
    return jsonResponse(500, {
      error: 'Eroare la citirea locațiilor live din Redis.',
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const { action, venueId } = parseRoute(request);
  const redis = getRedisClient();
  if (!redis) return missingRedisResponse();

  try {
    if (action === 'reset-all') {
      const snapshot = await resetAllVenues(redis);
      return jsonResponse(200, snapshot);
    }

    if ((action === 'join-queue' || action === 'leave-queue') && venueId) {
      const parsedBody = await readJsonBody(request);
      if (!parsedBody.ok) {
        return jsonResponse(400, { error: 'Payload JSON invalid.' });
      }

      const current = await getLiveVenueOrNull(redis, venueId);
      if (!current) {
        return jsonResponse(404, {
          error: `Locația ${venueId} nu a fost găsită.`,
        });
      }

      const nowMs = Date.now();
      const updated =
        action === 'join-queue'
          ? applyQueueJoin(current, parsedBody.body.groupSize, nowMs)
          : applyQueueLeave(current, parsedBody.body.groupSize, nowMs);

      const result = await persistUpdatedVenue(redis, updated, nowMs);
      return jsonResponse(200, result);
    }

    return jsonResponse(404, { error: 'Endpoint necunoscut.' });
  } catch (error) {
    console.error('[api/venues] POST failed:', error);
    return jsonResponse(500, {
      error: 'Eroare la actualizarea cozii live.',
    });
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const { action, venueId } = parseRoute(request);
  if (action || !venueId) {
    return jsonResponse(404, { error: 'Endpoint necunoscut.' });
  }

  const redis = getRedisClient();
  if (!redis) return missingRedisResponse();

  try {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.ok) {
      return jsonResponse(400, { error: 'Payload JSON invalid.' });
    }

    const current = await getLiveVenueOrNull(redis, venueId);
    if (!current) {
      return jsonResponse(404, {
        error: `Locația ${venueId} nu a fost găsită.`,
      });
    }

    const nowMs = Date.now();
    const updated = applyVenuePatch(
      current,
      parsedBody.body as VenuePatchPayload,
      nowMs,
    );
    const result = await persistUpdatedVenue(redis, updated, nowMs);
    return jsonResponse(200, result);
  } catch (error) {
    console.error('[api/venues] PATCH failed:', error);
    return jsonResponse(500, {
      error: 'Eroare la actualizarea locației.',
    });
  }
}
