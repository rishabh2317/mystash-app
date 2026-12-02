import { getBullmqCommandRedis, isRedisRequired } from '../../workers/redisConnection';

export const fallbackCooldownMs = 5 * 60_000;

export class YoutubeRateLimited extends Error {
  constructor(readonly retryAt: number, readonly deferred = false) {
    super('YouTube temporarily limited video downloads');
    this.name = 'YoutubeRateLimited';
  }
}

export function retryAfterMs(header: string | undefined, now = Date.now()): number | undefined {
  if (!header?.trim()) return undefined;
  const value = header.trim();
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 :
    /^[A-Za-z]{3},/.test(value) ? Date.parse(value) - now : NaN;
  return Number.isSafeInteger(delay) ? Math.max(0, delay) : undefined;
}

// A short-lived lock admits one recovery download after the cooldown expires.
// Keeping the cooldown and recovery keys in one slot makes the transition atomic.
const key = '{find-youtube-download}:';
const acquire = `
local remaining = redis.call('pttl',KEYS[1])
if remaining > 0 then return remaining end
if redis.call('exists',KEYS[2]) == 0 then return 0 end
if redis.call('set',KEYS[3],ARGV[1],'PX',90000,'NX') then return 0 end
return math.max(1,redis.call('pttl',KEYS[3]))`;
const block = `
local delay=math.max(tonumber(ARGV[1]),redis.call('pttl',KEYS[1]))
redis.call('set',KEYS[1],'1','PX',delay)
redis.call('set',KEYS[2],'1','PX',delay+86400000)
redis.call('del',KEYS[3])
return delay`;
const release = `
if redis.call('get',KEYS[3]) == ARGV[1] then
  redis.call('del',KEYS[3])
  if ARGV[2]=='ok' then redis.call('del',KEYS[2]) end
end
return 0`;

let localUntil = 0;
async function command(script: string, ...args: string[]) {
  try {
    const redis = getBullmqCommandRedis();
    if (redis.status === 'wait') await redis.connect();
    return Number(await redis.eval(script,3,key+'cooldown',key+'recovering',key+'probe',...args));
  } catch (err) {
    if (isRedisRequired()) throw err;
    return 0;
  }
}

export async function guardedYoutubeDownload<T>(token:string, download:()=>Promise<T>):Promise<T> {
  const wait = Math.max(localUntil-Date.now(),await command(acquire,token));
  if (wait > 0) throw new YoutubeRateLimited(Date.now()+wait,true);
  let succeeded = false;
  try {
    const result = await download();
    succeeded = true;
    return result;
  } catch (err) {
    if (err instanceof YoutubeRateLimited) {
      localUntil = Math.max(localUntil,err.retryAt);
      const delay = await command(block,String(Math.max(1000,localUntil-Date.now())));
      throw new YoutubeRateLimited(Math.max(localUntil,Date.now()+delay));
    }
    throw err;
  } finally {
    await command(release,token,succeeded?'ok':'failed');
  }
}
