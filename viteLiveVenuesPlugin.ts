import { previewTurn } from './src/core/agent/preview';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Connect, Plugin } from 'vite';
import {
  resolveGeminiApiKey,
  runFestivalAgentTurn,
  sanitizeTranscriptTurns,
} from './src/core/agent/geminiFestivalAgent';
import { createDefaultLiveFestivalState } from './src/core/domain/seed';
import type {
  FestivalCommand,
  FestivalStateSnapshot,
} from './src/core/domain/types';
import {
  InMemoryCasFestivalRepository,
  isValidFestivalSnapshot,
} from './src/core/repository/festivalRepository';
import {
  createInitialWorldState,
  projectSnapshot,
  type FestivalWorldState,
  type SnapshotScope,
} from './src/lib/festivalEngine';
import {
  dispatchFestivalApiRequest,
  resolveSnapshotScope,
} from './src/lib/festivalApiRouter';

const SSE_PROXY_FLUSH_COMMENT = `: ${' '.repeat(2048)}\n\n`;
const LOCAL_CACHE_FILE = path.resolve(process.cwd(), '.cache', 'festival-state.json');

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Invalid JSON payload'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-SetRoute-Realtime', 'sse');
  res.end(body);
}

function isLegacyVenuesApiPath(pathname: string): boolean {
  return (
    pathname === '/api/venues' ||
    pathname.startsWith('/api/venues/') ||
    pathname === '/api/routes' ||
    pathname.startsWith('/api/routes/') ||
    pathname.startsWith('/api/slots/') ||
    pathname.startsWith('/api/swaps/') ||
    pathname === '/api/checkin'
  );
}

function isHybridFestivalApiPath(pathname: string): boolean {
  return (
    pathname === '/api/festival' ||
    pathname === '/api/festival/stream' ||
    pathname === '/api/festival/command' ||
    pathname === '/api/agent'
  );
}

function loadCachedFestivalState(enableDiskCache: boolean): FestivalStateSnapshot {
  const nowMs = Date.now();
  if (!enableDiskCache) {
    return createDefaultLiveFestivalState(nowMs);
  }
  try {
    if (fs.existsSync(LOCAL_CACHE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(LOCAL_CACHE_FILE, 'utf8')) as unknown;
      if (
        isValidFestivalSnapshot(raw) &&
        raw.venues.length === 14 &&
        typeof raw.serverNowMs === 'number' &&
        Math.abs(nowMs - raw.serverNowMs) <= 45 * 60_000
      ) {
        return raw;
      }
    }
  } catch {
    // Ignore corrupt cache and re-seed fresh
  }
  return createDefaultLiveFestivalState(nowMs);
}

function enrichWithRuntimeConfig(
  snap: FestivalStateSnapshot,
): FestivalStateSnapshot {
  return {
    ...snap,
    opsConfig: {
      ...snap.opsConfig,
      geminiConfigured: Boolean(resolveGeminiApiKey()),
    },
  };
}

export function createLiveVenuesMiddleware(options?: {
  enableDiskCache?: boolean;
}): {
  middleware: Connect.NextHandleFunction;
  stop: () => void;
} {
  const enableDiskCache =
    options?.enableDiskCache ?? !Boolean(process.env.VITEST);

  // 1. Unified Hybrid Festival Repository (v2) with debounced disk persistence & SSE broadcast
  const festivalSseClients = new Set<ServerResponse>();
  let persistTimer: NodeJS.Timeout | null = null;

  const schedulePersist = (snap: FestivalStateSnapshot) => {
    if (!enableDiskCache) return;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      try {
        fs.mkdirSync(path.dirname(LOCAL_CACHE_FILE), { recursive: true });
        fs.writeFileSync(LOCAL_CACHE_FILE, JSON.stringify(snap), 'utf8');
      } catch {
        // Ignore write errors
      }
    }, 350);
    persistTimer.unref?.();
  };

  const broadcastFestivalSnapshot = (snap: FestivalStateSnapshot) => {
    schedulePersist(snap);
    if (festivalSseClients.size === 0) return;
    const payload = JSON.stringify(enrichWithRuntimeConfig(snap));
    const frame = `event: festival_state\ndata: ${payload}\n\n${SSE_PROXY_FLUSH_COMMENT}`;
    for (const client of festivalSseClients) {
      try {
        client.write(frame);
      } catch {
        festivalSseClients.delete(client);
      }
    }
  };

  const festivalRepo = new InMemoryCasFestivalRepository({
    initialState: loadCachedFestivalState(enableDiskCache),
    onMutate: broadcastFestivalSnapshot,
  });

  // Periodic background tick so autonomous ambient responses (~4.5s) and escrow TTLs push live over SSE!
  const ambientTickTimer = setInterval(() => {
    void festivalRepo.getSnapshot(Date.now());
  }, 1500);
  ambientTickTimer.unref();

  // 2. Legacy /api/venues compatibility layer
  let legacyState: FestivalWorldState = createInitialWorldState();
  const legacySseClients = new Map<ServerResponse, SnapshotScope>();

  const broadcastLegacy = (): void => {
    if (legacySseClients.size === 0) return;
    const nowMs = Date.now();
    for (const [client, scope] of legacySseClients.entries()) {
      const snapshot = projectSnapshot(legacyState, scope, nowMs);
      const frame = `event: venues\ndata: ${JSON.stringify(snapshot)}\n\n${SSE_PROXY_FLUSH_COMMENT}`;
      try {
        client.write(frame);
      } catch {
        legacySseClients.delete(client);
      }
    }
  };

  const keepAliveTimer = setInterval(() => {
    for (const client of festivalSseClients) {
      try {
        client.write(': keepalive\n\n');
      } catch {
        festivalSseClients.delete(client);
      }
    }
    for (const client of legacySseClients.keys()) {
      try {
        client.write(': keepalive\n\n');
      } catch {
        legacySseClients.delete(client);
      }
    }
  }, 15_000);
  keepAliveTimer.unref();

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    const method = (req.method ?? 'GET').toUpperCase();

    // --- Hybrid Festival Engine & Multi-Turn Gemini Agent Endpoints ---
    if (isHybridFestivalApiPath(pathname)) {
      if (method === 'GET' && pathname === '/api/festival/stream') {
        req.socket?.setNoDelay?.(true);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();

        festivalSseClients.add(res);
        const cleanup = () => {
          festivalSseClients.delete(res);
        };
        req.on('close', cleanup);
        res.on('close', cleanup);

        void festivalRepo.getSnapshot(Date.now()).then((snap) => {
          if (!festivalSseClients.has(res)) return;
          res.write(SSE_PROXY_FLUSH_COMMENT);
          res.write(
            `event: festival_state\ndata: ${JSON.stringify(enrichWithRuntimeConfig(snap))}\n\n${SSE_PROXY_FLUSH_COMMENT}`,
          );
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/festival') {
        void festivalRepo
          .getSnapshot(Date.now())
          .then((snap) => sendJson(res, 200, enrichWithRuntimeConfig(snap)))
          .catch(() =>
            sendJson(res, 500, {
              error: 'Eroare la citirea stării festivalului.',
            }),
          );
        return;
      }

      if (method === 'POST' && pathname === '/api/festival/command') {
        void readJsonBody(req)
          .then(async (body) => {
            if (typeof body.type !== 'string') {
              sendJson(res, 400, { error: 'Lipsește tipul comenzii (`type`).' });
              return;
            }
            const result = await festivalRepo.executeCommand(
              body as unknown as FestivalCommand,
              Date.now(),
            );
            sendJson(res, result.status, {
              ...result,
              snapshot: enrichWithRuntimeConfig(result.snapshot),
            });
          })
          .catch(() => {
            sendJson(res, 400, { error: 'Payload JSON invalid.' });
          });
        return;
      }

      if (method === 'POST' && pathname === '/api/agent') {
        void readJsonBody(req)
          .then(async (body) => {
            const crewId =
              typeof body.crewId === 'string' ? body.crewId.trim() : '';
            const message =
              typeof body.message === 'string' ? body.message.trim() : '';
            if (!crewId) {
              sendJson(res, 400, { error: 'Lipsește `crewId`.' });
              return;
            }
            if(body.mode==='preview'){
              const preview=await previewTurn(festivalRepo,crewId,body);
              sendJson(res,200,preview);return;
            }
            const turn = await runFestivalAgentTurn({
              repository: festivalRepo,
              crewId,
              message,
              recentMessages: sanitizeTranscriptTurns(body.recentMessages),
              nowMs: Date.now(),
            });
            sendJson(res, 200, {
              ...turn,
              snapshot: enrichWithRuntimeConfig(turn.snapshot),
            });
          })
          .catch(() => {
            sendJson(res, 500, {
              error: 'Eroare la procesarea mesajului AI.',
            });
          });
        return;
      }

      sendJson(res, 405, { error: 'Metodă HTTP nepermisă.' });
      return;
    }

    // --- Legacy /api/venues compatibility ---
    if (!isLegacyVenuesApiPath(pathname)) {
      next();
      return;
    }

    if (method === 'GET' && pathname === '/api/venues/stream') {
      const scope = resolveSnapshotScope(parsedUrl.searchParams);
      req.socket?.setNoDelay?.(true);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const initialSnapshot = projectSnapshot(legacyState, scope, Date.now());
      res.write(SSE_PROXY_FLUSH_COMMENT);
      res.write(
        `event: venues\ndata: ${JSON.stringify(initialSnapshot)}\n\n${SSE_PROXY_FLUSH_COMMENT}`,
      );
      legacySseClients.set(res, scope);

      const cleanup = () => {
        legacySseClients.delete(res);
      };
      req.on('close', cleanup);
      res.on('close', cleanup);
      return;
    }

    const handleLegacyWithBody = (body: Record<string, unknown>) => {
      const result = dispatchFestivalApiRequest({
        state: legacyState,
        method,
        pathname,
        searchParams: parsedUrl.searchParams,
        body,
        nowMs: Date.now(),
      });
      legacyState = result.nextState;
      if (result.mutated) {
        broadcastLegacy();
      }
      sendJson(res, result.status, result.payload);
    };

    if (method === 'GET' || method === 'DELETE') {
      handleLegacyWithBody({});
      return;
    }

    void readJsonBody(req)
      .then(handleLegacyWithBody)
      .catch(() => {
        sendJson(res, 400, { error: 'Payload JSON invalid.' });
      });
  };

  const stop = () => {
    clearInterval(keepAliveTimer);
    clearInterval(ambientTickTimer);
    if (persistTimer) clearTimeout(persistTimer);
    for (const client of festivalSseClients) {
      try {
        client.end();
      } catch {
        // Ignore
      }
    }
    festivalSseClients.clear();
    for (const client of legacySseClients.keys()) {
      try {
        client.end();
      } catch {
        // Ignore
      }
    }
    legacySseClients.clear();
  };

  return { middleware, stop };
}

export function liveVenuesPlugin(): Plugin {
  const { middleware, stop } = createLiveVenuesMiddleware();
  return {
    name: 'setroute-live-venues-sse',
    configureServer(server) {
      server.middlewares.use(middleware);
      server.httpServer?.once('close', stop);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
      server.httpServer?.once('close', stop);
    },
  };
}
