import { access, constants } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { CONTENT_SOURCE_QUEUE } from '../src/content-source/jobs/jobIdentity';
import { createSupabaseAdmin } from '../src/supabase';
import { assertFindSchema } from '../src/user-import/find/schema';
import { hasIngestConsumer, redisPersistenceHealthy } from '../src/workers/ingestionRuntime';
import { getBullmqConnection, withTimeout } from '../src/workers/redisConnection';

async function check() {
  const version = process.env.FIND_VIDEO_VERSION ?? 'v1';
  if (!['both', 'v1', 'v2'].includes(version)) throw Error('Unknown Find version');
  await assertFindSchema(createSupabaseAdmin());
  if (version !== 'v1') {
    const model = process.env.FIND_WHISPER_MODEL;
    if (!model) throw Error('Missing FIND_WHISPER_MODEL');
    await access(model, constants.R_OK);
    for (const [cmd, flag] of [
      ['ffmpeg', '-version'],
      ['ffprobe', '-version'],
      ['yt-dlp', '--version'],
      [process.env.FIND_WHISPER_BIN || 'whisper-cli', '--help'],
    ] as const)
      execFileSync(cmd, [flag], { stdio: 'ignore', timeout: 15000 });
  }
  const redis = getBullmqConnection();
  try {
    if (redis.status === 'wait') await withTimeout(redis.connect(), 5000, 'Find Redis connection');
    const [clients, info, paused] = await withTimeout(
      Promise.all([
        redis.client('LIST'),
        redis.info('persistence'),
        redis.hexists('bull:' + CONTENT_SOURCE_QUEUE + ':meta', 'paused'),
      ]),
      5000,
      'Find queue readiness',
    );
    if (!redisPersistenceHealthy(info) || paused) throw Error('Redis unhealthy or Find queue paused');
    if (!hasIngestConsumer(String(clients), CONTENT_SOURCE_QUEUE, redis.options.db ?? 0))
      throw Error('No connected Find consumer in configured Redis database');
    console.log('Find schema and worker preflight passed for ' + version);
  } finally {
    redis.disconnect();
  }
}
check().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
