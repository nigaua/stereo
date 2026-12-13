import type { Redis } from '@upstash/redis';
import { applyFestivalCommand, tickFestivalState } from '../domain/reducer.js';
import { createDefaultLiveFestivalState } from '../domain/seed.js';
import type {
  FestivalCommand,
  FestivalCommandResult,
  FestivalStateSnapshot,
} from '../domain/types.js';

export const FESTIVAL_REDIS_STATE_KEY = 'setroute:festival:v2';
export const FESTIVAL_REDIS_VER_KEY = 'setroute:festival:v2:ver';
export const GEMINI_MODEL_COOLDOWNS_REDIS_KEY = 'setroute:gemini:cooldowns:v1';

export const REDIS_CAS_LUA_SCRIPT = `
local cur = redis.call('GET', KEYS[1])
if (not cur and ARGV[1] == '0') or (cur == ARGV[1]) then
  redis.call('SET', KEYS[1], ARGV[2])
  redis.call('SET', KEYS[2], ARGV[3])
  return 1
end
return 0
`;

export interface FestivalRepository {
  getSnapshot(nowMs?: number): Promise<FestivalStateSnapshot>;
  executeCommand(
    command: FestivalCommand,
    nowMs?: number,
  ): Promise<FestivalCommandResult>;
  getModelCooldowns?(): Promise<Record<string, number>>;
  setModelCooldown?(modelId: string, cooldownUntilMs: number): Promise<void>;
}

export function isValidFestivalSnapshot(
  raw: unknown,
): raw is FestivalStateSnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<FestivalStateSnapshot>;
  return (
    typeof obj.version === 'number' &&
    Array.isArray(obj.venues) &&
    obj.venues.length >= 13 &&
    Boolean(obj.sessions && typeof obj.sessions === 'object') &&
    Boolean(obj.crews && typeof obj.crews === 'object') &&
    Boolean(obj.bookings && typeof obj.bookings === 'object') &&
    Boolean(obj.clock && typeof obj.clock === 'object')
  );
}

export interface InMemoryCasOptions {
  initialState?: FestivalStateSnapshot;
  maxCasRetries?: number;
  onMutate?: (snapshot: FestivalStateSnapshot) => void;
  /** Deterministic concurrency test hook invoked between read and CAS commit */
  onBeforeCasCommit?: (attempt: number, command: FestivalCommand) => Promise<void> | void;
}

let inMemoryCooldownResetEpoch = 0;

export function clearAllInMemoryRepositoryCooldowns(): void {
  inMemoryCooldownResetEpoch += 1;
}

export class InMemoryCasFestivalRepository implements FestivalRepository {
  private currentState: FestivalStateSnapshot;
  private storeVersion: number;
  private readonly maxRetries: number;
  private readonly onMutate?: (snapshot: FestivalStateSnapshot) => void;
  private onBeforeCasCommit?: InMemoryCasOptions['onBeforeCasCommit'];
  private readonly persistedCooldowns = new Map<string, number>();
  private cooldownEpoch = inMemoryCooldownResetEpoch;

  constructor(options?: InMemoryCasOptions) {
    this.currentState =
      options?.initialState ?? createDefaultLiveFestivalState(Date.now());
    this.storeVersion = this.currentState.version;
    this.maxRetries = options?.maxCasRetries ?? 8;
    this.onMutate = options?.onMutate;
    this.onBeforeCasCommit = options?.onBeforeCasCommit;
  }

  public setBeforeCasHook(
    hook: InMemoryCasOptions['onBeforeCasCommit'],
  ): void {
    this.onBeforeCasCommit = hook;
  }

  private tryCasCommit(
    expectedStoreVersion: number,
    nextState: FestivalStateSnapshot,
  ): boolean {
    if (this.storeVersion !== expectedStoreVersion) {
      return false;
    }
    this.storeVersion += 1;
    nextState.version = this.storeVersion;
    this.currentState = structuredClone(nextState);
    this.onMutate?.(structuredClone(this.currentState));
    return true;
  }

  async getSnapshot(nowMs = Date.now()): Promise<FestivalStateSnapshot> {
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const readVer = this.storeVersion;
      const base = structuredClone(this.currentState);
      const ticked = tickFestivalState(base, nowMs);

      if (!ticked.mutated) {
        return ticked.state;
      }

      if (this.tryCasCommit(readVer, ticked.state)) {
        return structuredClone(this.currentState);
      }
    }
    return structuredClone(this.currentState);
  }

  async executeCommand(
    command: FestivalCommand,
    nowMs = Date.now(),
  ): Promise<FestivalCommandResult> {
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const readVer = this.storeVersion;
      const base = structuredClone(this.currentState);
      const result = applyFestivalCommand(base, command, nowMs);

      if (this.onBeforeCasCommit) {
        await this.onBeforeCasCommit(attempt, command);
      }

      if (!result.mutated) {
        return result;
      }

      if (this.tryCasCommit(readVer, result.snapshot)) {
        return {
          ...result,
          snapshot: structuredClone(this.currentState),
        };
      }
    }

    return {
      ok: false,
      status: 409,
      mutated: false,
      error:
        'Conflict de concurență (CAS) după reîncercări multiple. Reîncearcă acțiunea.',
      snapshot: structuredClone(this.currentState),
    };
  }

  private syncCooldownEpoch(): void {
    if (this.cooldownEpoch !== inMemoryCooldownResetEpoch) {
      this.persistedCooldowns.clear();
      this.cooldownEpoch = inMemoryCooldownResetEpoch;
    }
  }

  async getModelCooldowns(): Promise<Record<string, number>> {
    this.syncCooldownEpoch();
    const now = Date.now();
    const out: Record<string, number> = {};
    for (const [modelId, untilMs] of this.persistedCooldowns.entries()) {
      if (untilMs > now) {
        out[modelId] = untilMs;
      } else {
        this.persistedCooldowns.delete(modelId);
      }
    }
    return out;
  }

  async setModelCooldown(
    modelId: string,
    cooldownUntilMs: number,
  ): Promise<void> {
    if (!modelId || !Number.isFinite(cooldownUntilMs)) return;
    this.syncCooldownEpoch();
    this.persistedCooldowns.set(modelId, Math.round(cooldownUntilMs));
  }
}

export class UpstashCasFestivalRepository implements FestivalRepository {
  private readonly redis: Redis;
  private readonly maxRetries: number;

  constructor(redis: Redis, maxRetries = 6) {
    this.redis = redis;
    this.maxRetries = maxRetries;
  }

  private async readVersionAndState(
    nowMs: number,
  ): Promise<{ verStr: string; state: FestivalStateSnapshot }> {
    const [rawVer, rawState] = await this.redis.mget<
      [string | number | null, unknown]
    >(FESTIVAL_REDIS_VER_KEY, FESTIVAL_REDIS_STATE_KEY);

    let parsedState: unknown = rawState;
    if (typeof rawState === 'string') {
      try {
        parsedState = JSON.parse(rawState);
      } catch {
        parsedState = null;
      }
    }

    if (
      rawVer !== null &&
      rawVer !== undefined &&
      isValidFestivalSnapshot(parsedState) &&
      parsedState.version === Number(rawVer)
    ) {
      return {
        verStr: String(rawVer),
        state: parsedState,
      };
    }

    // Seed initial live festival state atomically using expectedVer = '0'
    const initial = createDefaultLiveFestivalState(nowMs);
    initial.version = 1;
    const committed = await this.tryLuaCas(
      '0',
      '1',
      initial,
    );
    if (committed) {
      return { verStr: '1', state: initial };
    }

    // Another request seeded or updated simultaneously — atomic MGET re-read
    const [retryVer, retryState] = await this.redis.mget<
      [string | number | null, unknown]
    >(FESTIVAL_REDIS_VER_KEY, FESTIVAL_REDIS_STATE_KEY);
    let hydrated: unknown = retryState;
    if (typeof retryState === 'string') {
      try {
        hydrated = JSON.parse(retryState);
      } catch {
        hydrated = null;
      }
    }
    return {
      verStr: String(retryVer ?? '1'),
      state: isValidFestivalSnapshot(hydrated) ? hydrated : initial,
    };
  }

  private async tryLuaCas(
    expectedVerStr: string,
    nextVerStr: string,
    nextState: FestivalStateSnapshot,
  ): Promise<boolean> {
    const serialized = JSON.stringify(nextState);
    const res = await this.redis.eval(
      REDIS_CAS_LUA_SCRIPT,
      [FESTIVAL_REDIS_VER_KEY, FESTIVAL_REDIS_STATE_KEY],
      [expectedVerStr, nextVerStr, serialized],
    );
    return Number(res) === 1;
  }

  async getSnapshot(nowMs = Date.now()): Promise<FestivalStateSnapshot> {
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const { verStr, state } = await this.readVersionAndState(nowMs);
      const ticked = tickFestivalState(state, nowMs);
      if (!ticked.mutated) {
        return ticked.state;
      }

      const nextVerNum = (Number(verStr) || 0) + 1;
      ticked.state.version = nextVerNum;
      const ok = await this.tryLuaCas(verStr, String(nextVerNum), ticked.state);
      if (ok) {
        return ticked.state;
      }
    }
    const { state } = await this.readVersionAndState(nowMs);
    return tickFestivalState(state, nowMs).state;
  }

  async executeCommand(
    command: FestivalCommand,
    nowMs = Date.now(),
  ): Promise<FestivalCommandResult> {
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const { verStr, state } = await this.readVersionAndState(nowMs);
      const result = applyFestivalCommand(state, command, nowMs);

      if (!result.mutated) {
        return result;
      }

      const nextVerNum = (Number(verStr) || 0) + 1;
      result.snapshot.version = nextVerNum;
      const committed = await this.tryLuaCas(
        verStr,
        String(nextVerNum),
        result.snapshot,
      );
      if (committed) {
        return result;
      }
    }

    const latest = await this.getSnapshot(nowMs);
    return {
      ok: false,
      status: 409,
      mutated: false,
      error:
        'Conflict de concurență la salvare după reîncercări multiple. Te rugăm să încerci din nou.',
      snapshot: latest,
    };
  }

  async getModelCooldowns(): Promise<Record<string, number>> {
    try {
      const redisLike = this.redis as unknown as {
        hgetall?: (key: string) => Promise<Record<string, unknown> | null>;
        get?: (key: string) => Promise<unknown>;
      };
      const now = Date.now();
      let rawMap: Record<string, unknown> | null = null;
      if (typeof redisLike.hgetall === 'function') {
        rawMap = await redisLike.hgetall(GEMINI_MODEL_COOLDOWNS_REDIS_KEY);
      } else if (typeof redisLike.get === 'function') {
        const raw = await redisLike.get(GEMINI_MODEL_COOLDOWNS_REDIS_KEY);
        if (typeof raw === 'string') {
          rawMap = JSON.parse(raw) as Record<string, unknown>;
        } else if (raw && typeof raw === 'object') {
          rawMap = raw as Record<string, unknown>;
        }
      }
      if (!rawMap || typeof rawMap !== 'object') return {};
      const out: Record<string, number> = {};
      for (const [modelId, val] of Object.entries(rawMap)) {
        const num = Number(val);
        if (Number.isFinite(num) && num > now) {
          out[modelId] = num;
        }
      }
      return out;
    } catch {
      return {};
    }
  }

  async setModelCooldown(
    modelId: string,
    cooldownUntilMs: number,
  ): Promise<void> {
    if (!modelId || !Number.isFinite(cooldownUntilMs)) return;
    try {
      const rounded = Math.round(cooldownUntilMs);
      const redisLike = this.redis as unknown as {
        hset?: (key: string, kv: Record<string, number>) => Promise<unknown>;
        expire?: (key: string, seconds: number) => Promise<unknown>;
        get?: (key: string) => Promise<unknown>;
        set?: (
          key: string,
          value: string,
          opts?: { ex?: number },
        ) => Promise<unknown>;
      };
      if (typeof redisLike.hset === 'function') {
        await redisLike.hset(GEMINI_MODEL_COOLDOWNS_REDIS_KEY, {
          [modelId]: rounded,
        });
        if (typeof redisLike.expire === 'function') {
          await redisLike.expire(GEMINI_MODEL_COOLDOWNS_REDIS_KEY, 3600);
        }
      } else if (
        typeof redisLike.get === 'function' &&
        typeof redisLike.set === 'function'
      ) {
        const current = await this.getModelCooldowns();
        current[modelId] = rounded;
        await redisLike.set(
          GEMINI_MODEL_COOLDOWNS_REDIS_KEY,
          JSON.stringify(current),
          { ex: 3600 },
        );
      }
    } catch {
      // Non-blocking best-effort cache persistence
    }
  }
}
