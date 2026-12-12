import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { FestivalZone, GroupPlanInput } from '../src/shared/types';
import { createDatabase } from './db';
import {
  DomainError,
  cancelBooking,
  cancelStandby,
  checkInPass,
  createDirectBooking,
  evaluateAllSessions,
  expireAllPendingOffers,
  expireDueOffers,
  getPassDetail,
  getSnapshot,
  joinStandby,
  opsReset,
  opsSetClock,
  opsUpdateShow,
  recordWalkIn,
  respondToOffer,
  updatePass,
} from './engine';
import { parseRomanianPlan } from './parser';
import { type SseHub, createSseHub } from './sse';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getPrivateLanPriority(ip: string): number {
  if (ip.startsWith('192.168.')) return 1;
  if (ip.startsWith('10.')) return 2;
  const match172 = /^172\.(\d+)\./.exec(ip);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return 3;
  }
  return 4;
}

export function detectNetworkInfo(port: number): {
  lanOrigin: string;
  port: number;
  ipv4Addresses: string[];
} {
  const interfaces = os.networkInterfaces();
  const candidates: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && entry.address) {
        candidates.push(entry.address);
      }
    }
  }

  const uniqueIps = Array.from(new Set(candidates)).sort(
    (a, b) => getPrivateLanPriority(a) - getPrivateLanPriority(b),
  );

  const primaryIp = uniqueIps[0] ?? 'localhost';
  return {
    lanOrigin: `http://${primaryIp}:${port}`,
    port,
    ipv4Addresses: uniqueIps,
  };
}

export interface ApiAppInstance {
  app: Express;
  db: Database.Database;
  sseHub: SseHub;
  getLanOrigin: () => string;
}

export function createApiApp(options?: {
  db?: Database.Database;
  port?: number;
  startTicker?: boolean;
}): ApiAppInstance {
  const port = options?.port ?? (Number(process.env.PORT) || 3000);
  const db = options?.db ?? createDatabase();
  const getLanOrigin = () => detectNetworkInfo(port).lanOrigin;
  const sseHub = createSseHub(db, getLanOrigin, {
    startTicker: options?.startTicker ?? true,
  });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  // Strict root redirect to Fan PWA
  app.get('/', (_req: Request, res: Response) => {
    res.redirect(302, '/app');
  });

  app.get('/api/network-info', (_req: Request, res: Response) => {
    res.json(detectNetworkInfo(port));
  });

  app.get('/api/state', (_req: Request, res: Response) => {
    const nowMs = Date.now();
    const expired = expireDueOffers(db, nowMs);
    const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
    if (expired > 0) {
      sseHub.broadcast(snapshot);
    }
    res.json(snapshot);
  });

  app.get('/api/events', (req: Request, res: Response) => {
    const nowMs = Date.now();
    expireDueOffers(db, nowMs);
    const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
    sseHub.subscribe(req, res, snapshot);
  });

  app.post('/api/parse-plan', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
      if (!prompt.trim()) {
        throw new DomainError('Introduceți descrierea planului vostru.', 400);
      }
      const currentSnapshot = getSnapshot(db, getLanOrigin());
      const { plan: parsedPlan, parserSource } = await parseRomanianPlan(
        prompt,
        currentSnapshot.shows,
        currentSnapshot.festivalClock,
      );
      const { plan, evaluations } = evaluateAllSessions(db, parsedPlan);
      res.json({ plan, evaluations, parserSource });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/evaluate', (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawPlan = (req.body?.plan ?? req.body ?? {}) as Partial<GroupPlanInput>;
      const result = evaluateAllSessions(db, rawPlan);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/bookings', (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionId = String(req.body?.sessionId ?? '').trim();
      if (!sessionId) {
        throw new DomainError('Lipsește sessionId.', 400);
      }
      const plan = (req.body?.plan ?? {}) as Partial<GroupPlanInput>;
      const nowMs = Date.now();
      const booking = createDirectBooking(db, sessionId, plan, nowMs);
      const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
      sseHub.broadcast(snapshot);
      res.status(201).json({ booking, snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/bookings/:id/cancel', (req: Request, res: Response, next: NextFunction) => {
    try {
      const nowMs = Date.now();
      cancelBooking(db, String(req.params.id), nowMs);
      const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
      sseHub.broadcast(snapshot);
      res.json({ snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/standby', (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawPlan = (req.body?.plan ?? req.body ?? {}) as Partial<GroupPlanInput>;
      const nowMs = Date.now();
      const standbyRequest = joinStandby(db, rawPlan, nowMs);
      const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
      sseHub.broadcast(snapshot);
      res.status(201).json({ standbyRequest, snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/standby/:id/cancel', (req: Request, res: Response, next: NextFunction) => {
    try {
      const nowMs = Date.now();
      cancelStandby(db, String(req.params.id), nowMs);
      const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
      sseHub.broadcast(snapshot);
      res.json({ snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/passes/:code', (req: Request, res: Response, next: NextFunction) => {
    try {
      const detail = getPassDetail(db, String(req.params.code), getLanOrigin());
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/passes/:code', (req: Request, res: Response, next: NextFunction) => {
    try {
      const nowMs = Date.now();
      const patch: { currentZone?: FestivalZone; flexible?: boolean } = {};
      if (req.body?.currentZone !== undefined) {
        patch.currentZone = req.body.currentZone as FestivalZone;
      }
      if (req.body?.flexible !== undefined) {
        patch.flexible = Boolean(req.body.flexible);
      }
      const detail = updatePass(db, String(req.params.code), patch, getLanOrigin(), nowMs);
      sseHub.broadcast(detail.snapshot);
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/offers/:id/respond', (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = req.body?.actor;
      if (actor !== 'FLEX' && actor !== 'STANDBY') {
        throw new DomainError('Actor invalid (trebuie FLEX sau STANDBY).', 400);
      }
      const accept = Boolean(req.body?.accept);
      const nowMs = Date.now();
      const offer = respondToOffer(db, String(req.params.id), { actor, accept }, nowMs);
      const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
      sseHub.broadcast(snapshot);
      res.json({ offer, snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/sessions/:id/walkin', (req: Request, res: Response, next: NextFunction) => {
    try {
      const partySize = Number(req.body?.partySize ?? req.body?.count);
      const nowMs = Date.now();
      const booking = recordWalkIn(db, String(req.params.id), partySize, nowMs);
      const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
      sseHub.broadcast(snapshot);
      res.status(201).json({ booking, snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/checkin', (req: Request, res: Response, next: NextFunction) => {
    try {
      const passCode = String(req.body?.passCode ?? '').trim();
      if (!passCode) {
        throw new DomainError('Introduceți codul de pass.', 400);
      }
      const presentCount =
        req.body?.presentCount === undefined || req.body?.presentCount === null
          ? undefined
          : Number(req.body.presentCount);
      const nowMs = Date.now();
      const { httpStatus, payload } = checkInPass(
        db,
        passCode,
        presentCount,
        getLanOrigin(),
        nowMs,
      );
      sseHub.broadcast(payload.snapshot);
      res.status(httpStatus).json(payload);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ops/clock', (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawClock = req.body?.clockHHMM ?? req.body?.clock ?? req.body?.festivalClock;
      if (rawClock === undefined || rawClock === null || rawClock === '') {
        throw new DomainError('Introduceți ora festivalului (HH:MM).', 400);
      }
      const nowMs = Date.now();
      opsSetClock(db, rawClock as string | number, nowMs);
      const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
      sseHub.broadcast(snapshot);
      res.json({ snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ops/shows', (req: Request, res: Response, next: NextFunction) => {
    try {
      const showId = String(req.body?.showId ?? '').trim();
      const rawTime = req.body?.timeHHMM ?? req.body?.time ?? req.body?.timeMinutes;
      if (!showId || rawTime === undefined || rawTime === null || rawTime === '') {
        throw new DomainError('Specificați showId și ora (HH:MM).', 400);
      }
      const nowMs = Date.now();
      opsUpdateShow(db, showId, rawTime as string | number, nowMs);
      const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
      sseHub.broadcast(snapshot);
      res.json({ snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ops/expire-offers', (_req: Request, res: Response, next: NextFunction) => {
    try {
      const expiredCount = expireAllPendingOffers(db);
      const snapshot = getSnapshot(db, getLanOrigin());
      sseHub.broadcast(snapshot);
      res.json({ expiredCount, snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/ops/reset', (_req: Request, res: Response, next: NextFunction) => {
    try {
      const nowMs = Date.now();
      opsReset(db, nowMs);
      const snapshot = getSnapshot(db, getLanOrigin(), nowMs);
      sseHub.broadcast(snapshot);
      res.json({ snapshot });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API inexistent.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof DomainError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'Eroare internă de server.';
    res.status(400).json({ error: message });
  });

  return { app, db, sseHub, getLanOrigin };
}

export async function startServer(): Promise<void> {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  const { app, getLanOrigin } = createApiApp({ port, startTicker: true });

  const projectRoot = path.resolve(__dirname, '..');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: projectRoot,
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(projectRoot, 'dist');
    const indexHtml = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir, { index: false }));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res
          .status(503)
          .send('Frontend build not found in dist/. Run "npm run build" before production start.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    const lanOrigin = getLanOrigin();
    console.log(`[SetRoute] Server listening on http://0.0.0.0:${port}`);
    console.log(`[SetRoute] LAN QR Origin: ${lanOrigin}`);
    console.log(`[SetRoute] Fan PWA: ${lanOrigin}/app | Staff Console: ${lanOrigin}/staff | QR: ${lanOrigin}/qr`);
  });
}

const isExecutedDirectly =
  process.env.VITEST !== 'true' &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === __filename;

if (isExecutedDirectly) {
  startServer().catch((err) => {
    console.error('[SetRoute] Failed to start server:', err);
    process.exit(1);
  });
}
