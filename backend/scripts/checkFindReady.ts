import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { findBuildId, verifyFindBuild } from '../src/user-import/find/release';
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
  // A fresh compile is independent of stale local dist files and of release labels.
  const out = mkdtempSync(join(tmpdir(), 'find-release-'));
  let expected: string;
  try {
    execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--outDir', out], {
      timeout: 120000,
    });
    expected = findBuildId(out);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  const url = new URL(
    '/health/find',
    process.env.FIND_READY_API_URL || 'http://127.0.0.1:' + (process.env.PORT || '8787'),
  );
  const response = await fetch(url, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error('Find API release probe unavailable: ' + response.status);
  const api = (await response.json()) as { build?: unknown };
  const { error: columnError } = await createSupabaseAdmin()
    .from('content_source_import_progress')
    .select('video_coverage')
    .limit(0);
  if (columnError && version !== 'v1') throw Error('Find video coverage column unavailable');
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
    verifyFindBuild(expected, api.build, String(clients), CONTENT_SOURCE_QUEUE, redis.options.db ?? 0);
    console.log('Find release build', expected);
    console.log('Find schema and worker preflight passed for ' + version);
  } finally {
    redis.disconnect();
  }
}
check().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
