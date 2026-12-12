import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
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

function isHandledApiPath(pathname: string): boolean {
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

export function createLiveVenuesMiddleware(): {
  middleware: Connect.NextHandleFunction;
  stop: () => void;
} {
  let state: FestivalWorldState = createInitialWorldState();
  const sseClients = new Map<ServerResponse, SnapshotScope>();

  const broadcast = (): void => {
    if (sseClients.size === 0) return;
    const nowMs = Date.now();
    for (const [client, scope] of sseClients.entries()) {
      const snapshot = projectSnapshot(state, scope, nowMs);
      const frame = `event: venues\ndata: ${JSON.stringify(snapshot)}\n\n${SSE_PROXY_FLUSH_COMMENT}`;
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const keepAliveTimer = setInterval(() => {
    if (sseClients.size === 0) return;
    for (const client of sseClients.keys()) {
      try {
        client.write(': keepalive\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 15_000);
  keepAliveTimer.unref();

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    const method = (req.method ?? 'GET').toUpperCase();

    if (!isHandledApiPath(pathname)) {
      next();
      return;
    }

    // GET /api/venues/stream — Per-client / Staff scoped Server-Sent Events
    if (method === 'GET' && pathname === '/api/venues/stream') {
      const scope = resolveSnapshotScope(parsedUrl.searchParams);
      req.socket?.setNoDelay?.(true);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const initialSnapshot = projectSnapshot(state, scope, Date.now());
      res.write(SSE_PROXY_FLUSH_COMMENT);
      res.write(
        `event: venues\ndata: ${JSON.stringify(initialSnapshot)}\n\n${SSE_PROXY_FLUSH_COMMENT}`,
      );
      sseClients.set(res, scope);

      const cleanup = () => {
        sseClients.delete(res);
      };
      req.on('close', cleanup);
      res.on('close', cleanup);
      return;
    }

    const handleWithBody = (body: Record<string, unknown>) => {
      const result = dispatchFestivalApiRequest({
        state,
        method,
        pathname,
        searchParams: parsedUrl.searchParams,
        body,
        nowMs: Date.now(),
      });
      state = result.nextState;
      if (result.mutated) {
        broadcast();
      }
      sendJson(res, result.status, result.payload);
    };

    if (method === 'GET' || method === 'DELETE') {
      handleWithBody({});
      return;
    }

    void readJsonBody(req)
      .then(handleWithBody)
      .catch(() => {
        sendJson(res, 400, { error: 'Payload JSON invalid.' });
      });
  };

  const stop = () => {
    clearInterval(keepAliveTimer);
    for (const client of sseClients.keys()) {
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
