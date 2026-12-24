import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import Redis from 'ioredis';
import { buildBullmqConnectionOptions } from '../workers/redisConnection';

export class Busy extends Error {
  readonly statusCode = 429;
  constructor() {
    super('Too many previews. Wait before retrying.');
  }
}
export class Cooling extends Error {
  constructor(
    readonly status: number,
    readonly seconds: number,
  ) {
    super('Merchant cooldown');
  }
}
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
let client: Redis | undefined;
function redis() {
  const endpoint = process.env.STUDIO_REDIS_URL;
  if (!endpoint) return;
  if (!client) {
    if (!/^rediss?:\/\//.test(endpoint)) throw new Busy();
    client = new Redis({
      ...buildBullmqConnectionOptions(endpoint),
      lazyConnect: false,
      enableOfflineQueue: true,
      maxRetriesPerRequest: 1,
      commandTimeout: 800,
      retryStrategy: (n) => Math.min(200 * n, 3000),
    });
    client.on('error', () => {
      /* failed commands are handled by the caller */
    });
  }
  return client;
}
const local = new Map<string, { expires: number; value: string }>();
async function get(key: string) {
  const db = redis();
  if (db) return db.get(key);
  const row = local.get(key);
  if (row && row.expires > Date.now()) return row.value;
  local.delete(key);
  return null;
}
async function put(key: string, value: string, seconds: number) {
  const db = redis();
  if (db) {
    await db.set(key, value, 'EX', seconds);
    return;
  }
  if (local.size >= 512) local.delete(local.keys().next().value!);
  local.set(key, { value, expires: Date.now() + 1000 * seconds });
}
const active = new Map<string, number>();
// Same expiring sorted-set lease pattern as merchant-pricing/sharedRefresh, applied per redirect.
const acquire = `
local t=redis.call('TIME')
local now=t[1]*1000+math.floor(t[2]/1000)
for i=1,2 do
 redis.call('ZREMRANGEBYSCORE',KEYS[i],'-inf',now)
 if redis.call('ZCARD',KEYS[i])>=tonumber(ARGV[i]) then return 0 end
end
for i=1,2 do
 redis.call('ZADD',KEYS[i],now+12000,ARGV[3])
 redis.call('PEXPIRE',KEYS[i],12000)
end
return 1`;
export async function withMerchant<T>(
  host: string,
  signal: AbortSignal,
  work: (cool: (status: number, seconds: number) => Promise<void>) => Promise<T>,
) {
  const db = redis();
  const key = 'studio:{fetch}:' + digest(host.replace(/^www\./, ''));
  const global = 'studio:{fetch}:global';
  const ticket = randomUUID();
  const until = Date.now() + 2200;
  while (true) {
    signal.throwIfAborted();
    const cooling = await get(key + ':cool');
    if (cooling) {
      const { status, expires } = JSON.parse(cooling);
      throw new Cooling(status, Math.max(1, Math.ceil((expires - Date.now()) / 1000)));
    }
    if (
      db
        ? await db.eval(acquire, 2, global, key, 16, 2, ticket)
        : (active.get(key) ?? 0) < 2 && (active.get(global) ?? 0) < 16
    )
      break;
    if (Date.now() >= until) throw new Busy();
    await wait(80 + Math.random() * 100, undefined, { signal });
  }
  if (!db) for (const k of [key, global]) active.set(k, (active.get(k) ?? 0) + 1);
  try {
    signal.throwIfAborted();
    return await work(async (status, seconds) => {
      const strikes = Math.min(6, Number((await get(key + ':strikes')) ?? 0) + 1);
      await put(key + ':strikes', String(strikes), 900);
      const backoff = Math.max(seconds, (status === 403 ? 300 : 15) * 2 ** (strikes - 1));
      await put(key + ':cool', JSON.stringify({ status, expires: Date.now() + backoff * 1000 }), backoff);
    });
  } finally {
    if (db)
      await db
        .multi()
        .zrem(key, ticket)
        .zrem(global, ticket)
        .exec()
        .catch(() => undefined);
    else
      for (const k of [key, global]) {
        const n = (active.get(k) ?? 1) - 1;
        if (n) active.set(k, n);
        else active.delete(k);
      }
  }
}

// Count attempts before network I/O, including timeouts and invalid responses.
const limits = new Map<string, { count: number; until: number }>();
export async function admitPreview(owner: string) {
  const db = redis();
  const key = 'studio:v2:limit:' + digest(owner);
  if (db) {
    const count = await db.eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],900) end; return n",
      1,
      key,
    );
    if (Number(count) > 80) throw new Busy();
    return;
  }
  const now = Date.now();
  let bucket = limits.get(key);
  if (!bucket || bucket.until <= now) {
    if (limits.size >= 5000) {
      for (const [k, v] of limits) if (v.until <= now) limits.delete(k);
      if (limits.size >= 5000) throw new Busy();
    }
    bucket = { count: 0, until: now + 900000 };
    limits.set(key, bucket);
  }
  if (++bucket.count > 80) throw new Busy();
}

// A shared lease protects only cold previews. Followers consume the same result,
// including controlled failures. Fencing prevents a slow previous owner writing.
export async function sharedPreview<T>(identity: string, load: () => Promise<T>): Promise<T> {
  const db = redis();
  if (!db) return load();
  const key = 'studio:{' + digest(identity) + '}:preview',
    lock = key + ':lock',
    ticket = randomUUID();
  const deadline = Date.now() + 14500;
  while (Date.now() < deadline) {
    const saved = await db.get(key);
    if (saved) {
      const entry = JSON.parse(saved);
      if (entry.failure) throw Error(entry.failure);
      return entry.value;
    }
    if (await db.set(lock, ticket, 'PX', 20000, 'NX')) {
      const finish = async (entry: object) => {
        const payload = JSON.stringify(entry);
        await db
          .eval(
            "if redis.call('GET',KEYS[1])==ARGV[1] then if string.len(ARGV[2])<131072 then redis.call('SET',KEYS[2],ARGV[2],'EX',8) end redis.call('DEL',KEYS[1]) end",
            2,
            lock,
            key,
            ticket,
            payload,
          )
          .catch(() => undefined);
      };
      try {
        const prior = await db.get(key);
        if (prior) {
          await db.eval(
            "if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('DEL',KEYS[1]) end",
            1,
            lock,
            ticket,
          );
          continue;
        }
        const value = await load();
        await finish({ value });
        return value;
      } catch (error) {
        await finish({
          failure:
            String((error as Error).message).match(/HTTP \d{3}|timeout|cooldown/i)?.[0] ||
            'Preview unavailable',
        });
        throw error;
      }
    }
    await wait(120 + Math.random() * 130);
  }
  throw new Busy();
}
