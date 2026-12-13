import { Redis } from '@upstash/redis';
import { resolveGeminiApiKey } from '../src/core/agent/geminiFestivalAgent.js';
import type {
  FestivalCommand,
  FestivalStateSnapshot,
} from '../src/core/domain/types.js';
import {
  InMemoryCasFestivalRepository,
  UpstashCasFestivalRepository,
  type FestivalRepository,
} from '../src/core/repository/festivalRepository.js';

let cachedRepo: FestivalRepository | null = null;

export function getServerFestivalRepository(): FestivalRepository {
  if (cachedRepo) return cachedRepo;

  const url =
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    process.env.REDIS_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    process.env.REDIS_REST_API_TOKEN;

  if (url && token) {
    const redis = new Redis({ url, token });
    cachedRepo = new UpstashCasFestivalRepository(redis);
    return cachedRepo;
  }

  console.warn(
    '[api/festival] Upstash Redis env vars not set; using in-memory CAS repository.',
  );
  cachedRepo = new InMemoryCasFestivalRepository();
  return cachedRepo;
}

function enrichSnapshotMeta(
  snapshot: FestivalStateSnapshot,
): FestivalStateSnapshot {
  return {
    ...snapshot,
    opsConfig: {
      ...snapshot.opsConfig,
      geminiConfigured: Boolean(resolveGeminiApiKey()),
    },
  };
}

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-SetRoute-Realtime': 'poll',
    },
  });
}

function resolvePathname(request: Request): string {
  const url = new URL(request.url);
  const apiPath = url.searchParams.get('apiPath');
  if (apiPath) {
    return apiPath.replace(/\/+$/, '') || '/';
  }
  return url.pathname.replace(/\/+$/, '') || '/';
}

export async function GET(request: Request): Promise<Response> {
  const pathname = resolvePathname(request);

  if (pathname === '/api/festival/stream') {
    return new Response(null, {
      status: 204,
      headers: {
        'Cache-Control': 'no-store',
        'X-SetRoute-Realtime': 'poll',
      },
    });
  }

  try {
    const repo = getServerFestivalRepository();
    const snapshot = enrichSnapshotMeta(await repo.getSnapshot(Date.now()));
    return jsonResponse(200, snapshot);
  } catch (error) {
    console.error('[api/festival] GET failed:', error);
    return jsonResponse(500, {
      error: 'Eroare la citirea stării live a festivalului.',
    });
  }
}

export async function POST(request: Request): Promise<Response> {
  const pathname = resolvePathname(request);
  if (pathname !== '/api/festival/command' && pathname !== '/api/festival') {
    return jsonResponse(404, { error: 'Endpoint necunoscut.' });
  }

  let body: Record<string, unknown>;
  try {
    const raw = (await request.text()).trim();
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse(400, { error: 'Payload JSON invalid.' });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { error: 'Payload JSON invalid.' });
  }

  if (typeof body.type !== 'string') {
    return jsonResponse(400, { error: 'Comanda lipsește câmpul `type`.' });
  }

  try {
    const repo = getServerFestivalRepository();
    const result = await repo.executeCommand(
      body as unknown as FestivalCommand,
      Date.now(),
    );
    return jsonResponse(result.status, {
      ...result,
      snapshot: enrichSnapshotMeta(result.snapshot),
    });
  } catch (error) {
    console.error('[api/festival] POST command failed:', error);
    return jsonResponse(500, {
      error: 'Eroare la procesarea comenzii live.',
    });
  }
}
