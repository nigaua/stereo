import { Redis } from '@upstash/redis';
import {
  createInitialWorldState,
  normalizeWorldState,
  type FestivalWorldState,
} from '../src/lib/festivalEngine.js';
import { dispatchFestivalApiRequest } from '../src/lib/festivalApiRouter.js';

const WORLD_STATE_KEY = 'setroute:world:v2';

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

function missingRedisResponse(): Response {
  console.error(
    '[api/venues] Upstash Redis credentials are not configured in environment variables.',
  );
  return jsonResponse(503, {
    error:
      'Baza de date live (Upstash Redis) nu este conectată încă pe acest deployment.',
  });
}

function resolvePathname(request: Request): {
  pathname: string;
  searchParams: URLSearchParams;
} {
  const url = new URL(request.url);
  const apiPath = url.searchParams.get('apiPath');
  if (apiPath) {
    return {
      pathname: apiPath.replace(/\/+$/, '') || '/',
      searchParams: url.searchParams,
    };
  }

  // Legacy query-param rewrite fallback
  const action = url.searchParams.get('action');
  const venueId = url.searchParams.get('id');
  if (action === 'stream') {
    return { pathname: '/api/venues/stream', searchParams: url.searchParams };
  }
  if (action === 'reset-all') {
    return { pathname: '/api/venues/reset-all', searchParams: url.searchParams };
  }
  if (venueId && (action === 'join-queue' || action === 'leave-queue')) {
    return {
      pathname: `/api/venues/${encodeURIComponent(venueId)}/${action}`,
      searchParams: url.searchParams,
    };
  }
  if (venueId && !action) {
    return {
      pathname: `/api/venues/${encodeURIComponent(venueId)}`,
      searchParams: url.searchParams,
    };
  }

  return {
    pathname: url.pathname.replace(/\/+$/, '') || '/',
    searchParams: url.searchParams,
  };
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

async function loadWorldState(redis: Redis, nowMs: number): Promise<FestivalWorldState> {
  const raw = await redis.get<unknown>(WORLD_STATE_KEY);
  if (!raw) {
    const initial = createInitialWorldState(nowMs);
    await redis.set(WORLD_STATE_KEY, initial);
    return initial;
  }
  return normalizeWorldState(raw, nowMs);
}

async function handleRequest(request: Request, method: string): Promise<Response> {
  const { pathname, searchParams } = resolvePathname(request);

  if (method === 'GET' && pathname === '/api/venues/stream') {
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
        'X-SetRoute-Realtime': 'poll',
      },
    });
  }

  const redis = getRedisClient();
  if (!redis) return missingRedisResponse();

  let body: Record<string, unknown> = {};
  if (method === 'POST' || method === 'PATCH') {
    const parsedBody = await readJsonBody(request);
    if (!parsedBody.ok) {
      return jsonResponse(400, { error: 'Payload JSON invalid.' });
    }
    body = parsedBody.body;
  }

  try {
    const nowMs = Date.now();
    const state = await loadWorldState(redis, nowMs);
    const result = dispatchFestivalApiRequest({
      state,
      method,
      pathname,
      searchParams,
      body,
      nowMs,
    });

    if (result.mutated) {
      await redis.set(WORLD_STATE_KEY, result.nextState);
    }

    return jsonResponse(result.status, result.payload);
  } catch (error) {
    console.error(`[api/venues] ${method} ${pathname} failed:`, error);
    return jsonResponse(500, {
      error: 'Eroare la sincronizarea datelor live cu serverul.',
    });
  }
}

export async function GET(request: Request): Promise<Response> {
  return handleRequest(request, 'GET');
}

export async function POST(request: Request): Promise<Response> {
  return handleRequest(request, 'POST');
}

export async function PATCH(request: Request): Promise<Response> {
  return handleRequest(request, 'PATCH');
}

export async function DELETE(request: Request): Promise<Response> {
  return handleRequest(request, 'DELETE');
}
