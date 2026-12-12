import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import {
  createColdStartVenues,
  type LiveVenue,
  type LiveVenuesSnapshot,
  type VenuePatchPayload,
} from './src/data/mockVenues';
import {
  applyQueueJoin,
  applyQueueLeave,
  applyVenuePatch,
} from './src/lib/liveVenuesStore';

const SSE_PROXY_FLUSH_COMMENT = `: ${' '.repeat(2048)}\n\n`;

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
        resolve(JSON.parse(raw) as Record<string, unknown>);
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

export function createLiveVenuesMiddleware(): {
  middleware: Connect.NextHandleFunction;
  stop: () => void;
} {
  let venues: LiveVenue[] = createColdStartVenues();
  let version = 1;
  const sseClients = new Set<ServerResponse>();

  const getSnapshot = (): LiveVenuesSnapshot => ({
    version,
    serverNowMs: Date.now(),
    venues,
  });

  const broadcast = (): void => {
    if (sseClients.size === 0) return;
    const frame = `event: venues\ndata: ${JSON.stringify(getSnapshot())}\n\n${SSE_PROXY_FLUSH_COMMENT}`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const keepAliveTimer = setInterval(() => {
    if (sseClients.size === 0) return;
    for (const client of sseClients) {
      try {
        client.write(': keepalive\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 15_000);
  keepAliveTimer.unref();

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const rawUrl = req.url ?? '';
    const pathname = rawUrl.split('?')[0].replace(/\/+$/, '') || '/';
    const method = (req.method ?? 'GET').toUpperCase();

    if (!pathname.startsWith('/api/venues')) {
      next();
      return;
    }

    // GET /api/venues/stream — Server-Sent Events
    if (method === 'GET' && pathname === '/api/venues/stream') {
      req.socket?.setNoDelay?.(true);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      res.write(SSE_PROXY_FLUSH_COMMENT);
      res.write(
        `event: venues\ndata: ${JSON.stringify(getSnapshot())}\n\n${SSE_PROXY_FLUSH_COMMENT}`,
      );
      sseClients.add(res);

      const cleanup = () => {
        sseClients.delete(res);
      };
      req.on('close', cleanup);
      res.on('close', cleanup);
      return;
    }

    // GET /api/venues — full snapshot
    if (method === 'GET' && pathname === '/api/venues') {
      sendJson(res, 200, getSnapshot());
      return;
    }

    // POST /api/venues/reset-all — strict Cold Start reset
    if (method === 'POST' && pathname === '/api/venues/reset-all') {
      venues = createColdStartVenues(Date.now());
      version += 1;
      broadcast();
      sendJson(res, 200, getSnapshot());
      return;
    }

    // POST /api/venues/:id/join-queue
    const joinMatch = /^\/api\/venues\/([^/]+)\/join-queue$/.exec(pathname);
    if (method === 'POST' && joinMatch) {
      const venueId = decodeURIComponent(joinMatch[1]);
      void readJsonBody(req)
        .then((body) => {
          const idx = venues.findIndex((v) => v.id === venueId);
          if (idx === -1) {
            sendJson(res, 404, { error: `Locația ${venueId} nu a fost găsită.` });
            return;
          }
          const updated = applyQueueJoin(venues[idx], body.groupSize, Date.now());
          venues = venues.map((v, i) => (i === idx ? updated : v));
          version += 1;
          broadcast();
          sendJson(res, 200, { venue: updated, snapshot: getSnapshot() });
        })
        .catch(() => {
          sendJson(res, 400, { error: 'Payload JSON invalid.' });
        });
      return;
    }

    // POST /api/venues/:id/leave-queue
    const leaveMatch = /^\/api\/venues\/([^/]+)\/leave-queue$/.exec(pathname);
    if (method === 'POST' && leaveMatch) {
      const venueId = decodeURIComponent(leaveMatch[1]);
      void readJsonBody(req)
        .then((body) => {
          const idx = venues.findIndex((v) => v.id === venueId);
          if (idx === -1) {
            sendJson(res, 404, { error: `Locația ${venueId} nu a fost găsită.` });
            return;
          }
          const updated = applyQueueLeave(venues[idx], body.groupSize, Date.now());
          venues = venues.map((v, i) => (i === idx ? updated : v));
          version += 1;
          broadcast();
          sendJson(res, 200, { venue: updated, snapshot: getSnapshot() });
        })
        .catch(() => {
          sendJson(res, 400, { error: 'Payload JSON invalid.' });
        });
      return;
    }

    // PATCH /api/venues/:id — manager live update
    const patchMatch = /^\/api\/venues\/([^/]+)$/.exec(pathname);
    if (method === 'PATCH' && patchMatch) {
      const venueId = decodeURIComponent(patchMatch[1]);
      void readJsonBody(req)
        .then((rawBody) => {
          const patch = rawBody as VenuePatchPayload;
          const idx = venues.findIndex((v) => v.id === venueId);
          if (idx === -1) {
            sendJson(res, 404, { error: `Locația ${venueId} nu a fost găsită.` });
            return;
          }
          const updated = applyVenuePatch(venues[idx], patch, Date.now());

          venues = venues.map((v, i) => (i === idx ? updated : v));
          version += 1;
          broadcast();
          sendJson(res, 200, { venue: updated, snapshot: getSnapshot() });
        })
        .catch(() => {
          sendJson(res, 400, { error: 'Payload JSON invalid.' });
        });
      return;
    }

    sendJson(res, 404, { error: 'Endpoint necunoscut.' });
  };

  const stop = () => {
    clearInterval(keepAliveTimer);
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // Ignore
      }
    }
    sseClients.clear();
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
