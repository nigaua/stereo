import type Database from 'better-sqlite3';
import type { Request, Response } from 'express';
import type { FestivalSnapshot } from '../src/shared/types';
import { expireDueOffers, getSnapshot } from './engine';

const PROXY_FLUSH_PADDING = `: ${' '.repeat(2048)}\n\n`;

export interface SseHub {
  subscribe: (req: Request, res: Response, initialSnapshot: FestivalSnapshot) => void;
  broadcast: (snapshot: FestivalSnapshot) => void;
  clientCount: () => number;
  stop: () => void;
}

export function createSseHub(
  db: Database.Database,
  getLanOrigin: () => string,
  options?: { startTicker?: boolean },
): SseHub {
  const clients = new Set<Response>();
  let ticks = 0;

  const broadcast = (snapshot: FestivalSnapshot): void => {
    if (clients.size === 0) return;
    const payload = `event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n${PROXY_FLUSH_PADDING}`;
    for (const client of clients) {
      try {
        client.write(payload);
      } catch {
        clients.delete(client);
      }
    }
  };

  const subscribe = (req: Request, res: Response, initialSnapshot: FestivalSnapshot): void => {
    req.socket?.setNoDelay?.(true);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    res.write(PROXY_FLUSH_PADDING);
    res.write(
      `event: snapshot\ndata: ${JSON.stringify(initialSnapshot)}\n\n${PROXY_FLUSH_PADDING}`,
    );
    clients.add(res);

    const cleanup = () => {
      clients.delete(res);
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
  };

  let interval: NodeJS.Timeout | null = null;
  if (options?.startTicker !== false) {
    interval = setInterval(() => {
      ticks++;
      try {
        const nowMs = Date.now();
        const expired = expireDueOffers(db, nowMs);
        if (expired > 0) {
          const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
          broadcast(snapshot);
        } else if (ticks % 15 === 0 && clients.size > 0) {
          for (const client of clients) {
            try {
              client.write(': keepalive\n\n');
            } catch {
              clients.delete(client);
            }
          }
        }
      } catch {
        // Ignore background tick errors if DB closed during shutdown
      }
    }, 1000);
    interval.unref();
  }

  const stop = (): void => {
    if (interval) {
      clearInterval(interval);
      interval = null;
    }
    for (const client of clients) {
      try {
        client.end();
      } catch {
        // Ignore
      }
    }
    clients.clear();
  };

  return {
    subscribe,
    broadcast,
    clientCount: () => clients.size,
    stop,
  };
}
