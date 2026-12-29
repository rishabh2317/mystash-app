import { hasIngestConsumer } from '../../workers/ingestionRuntime';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { runningFindBuild, verifyFindBuild } from '../../user-import/find/release';
import { Queue, QueueEvents, Worker } from 'bullmq';
import { InMemoryContentSourceRepository } from '../InMemoryContentSourceRepository';
import { InMemoryImportProgressRepository } from '../../user-import/ImportProgressRepository';
import { ContentSourceProcessor } from './ContentSourceProcessor';
import { createVideoExtractionAdapter } from './videoAdapter';
import { runProgressiveExtract } from '../../stages/progressiveExtract';
import { videoVersion, type VideoVersion } from '../../stages/findVideoPolicy';
import { CONTENT_SOURCE_QUEUE, contentSourceProcessingJobId } from '../jobs/jobIdentity';
import { discoveryDestination } from '../../shopping/discoveryDestination';
import { hypothesisMayResolve } from './userAttachPolicy';
import type { ProductCandidate } from '../../domain/types';

async function scenario(version: VideoVersion, degraded = false) {
  const sources = new InMemoryContentSourceRepository();
  const progress = new InMemoryImportProgressRepository();
  const source = await sources.insert({
    mediaKind: 'VIDEO',
    processingStatus: 'QUEUED',
    platform: 'youtube',
    externalId: 'abcdefghijk',
    canonicalUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
    pipelineVersion: 'fixture',
  });
  const id = randomUUID();
  const names = Array.from({ length: 8 }, (_, i) => 'Camera X' + (100 + i));
  const title = 'Top 9 picks - '+names.join(' and ');
  const products: ProductCandidate[] = names.map((name, i) => ({
    name,
    brand: null,
    model: 'X' + (100 + i),
    category: 'electronics',
    confidence: 0.97,
    sources: ['METADATA'],
    evidence: 'Named in title',
  }));
  let calls = 0;
  const processor = new ContentSourceProcessor({
    sources,
    progress,
    userImports: { listByContentSourceId: async () => [{ id, userId: 'test' }] },
    web: {
      enrich: async () => {
        throw Error('Unexpected web call');
      },
    },
    video: createVideoExtractionAdapter({} as SupabaseClient, async (params) => {
      calls++;
      return runProgressiveExtract(params, {
        context: async () => ({
          title,
          creator: '',
          description: '',
          descriptionSource: 'none',
          transcript: '',
          thumbnailUrl: null,
        }),
        readCache: async () => null,
        writeCache: async () => 'fixture',
        workDir: async () => '/no-files',
        video: { name: 'fixture', download: async () => ({ localPath: 'fixture', durationMs: 180000 }) },
        transcribe: async () => ({ state: 'silent', cues: [] }),
        adaptiveFrames: async () => ({
          durationMs: 180000,
          frames: [{ index: 0, timestampMs: 152000, storagePath: 'fixture' }],
        }),
        upload: async (_, batch) => ({ ...batch, objectPaths: [], sha256s: [] }),
        media: {
          name: 'fixture',
          analyze: async ({ frames }) => ({
            frames,
            objects: [
              {
                label: 'dress',
                attributes: { style: 'pleated', colour: 'green' },
                confidence: 0.89,
                timestampMs: 152000,
                frameIndex: 0,
              },
            ],
            ocr: [],
            scene: { label: 'unknown', confidence: 0 },
            logos: [],
            activities: [],
            providerMeta: {},
          }),
        },
        reasoner: {
          name: 'fixture',
          async reason({ context }) {
            if (context.media && degraded) throw Error('visual reasoning outage');
            return {
              products: context.media ? [] : products,
              places: [],
              meta: { provider: 'fixture', durationMs: 0 },
            };
          },
        },
        moreFrames: async () => [],
      });
    }),
  });
  const run = () =>
    videoVersion.run(version, () => processor.process({ contentSourceId: source.id, userImportId: id }));
  const verify = async () => {
    const rows = await sources.listProducts(source.id);
    const report = await progress.get(source.id);
    assert.equal(calls, 1);
    if (version === 'v1') {
      assert.equal(rows.length, 3);
      assert.equal(report?.videoCoverage, undefined);
    } else {
      assert.equal(rows.length, 9);
      assert.ok(names.every((name) => rows.some((p) => p.name === name)));
      const dress = rows.find((p) => p.name === 'green pleated dress')!;
      assert.ok(dress && dress.evidence.discoveryEligible);
      assert.equal(hypothesisMayResolve(dress), false);
      assert.ok(discoveryDestination({ ...dress, country: 'IN' }));
      assert.equal(report?.videoCoverage?.visual, degraded ? 'partial' : 'sampled');
      assert.equal(report?.evidenceComplete, !degraded);
      assert.equal(report?.products, degraded ? 'failed' : 'complete');
    }
    return rows.length;
  };
  return { run, verify, id: source.id };
}

test('paired Find processor replay preserves additional discoveries, including after reasoning failure', async () => {
  for (const arm of [await scenario('v1'), await scenario('v2'), await scenario('v2', true)]) {
    await arm.run();
    await arm.verify();
  }
});

if (process.env.FIND_REPLAY_SOCKET)
  test('isolated Redis workers process both versions and coalesce repeated shares', async () => {
    const connection = { path: process.env.FIND_REPLAY_SOCKET!, maxRetriesPerRequest: null };
    const opts = { connection }; // Private Redis instance per test run.
    const queue = new Queue(CONTENT_SOURCE_QUEUE, opts);
    const events = new QueueEvents(CONTENT_SOURCE_QUEUE, opts);
    const arms = [await scenario('v1'), await scenario('v2')];
    const worker = new Worker(CONTENT_SOURCE_QUEUE, (job) => arms[job.data.arm]!.run(), {
      ...opts,
      name: runningFindBuild(),
      concurrency: 2,
    });
    try {
      await Promise.all([worker.waitUntilReady(), events.waitUntilReady()]);
      const client = await queue.client;
      assert.ok('client' in client && typeof client.client === 'function');
      const clients = String(await client.client('LIST'));
      verifyFindBuild(runningFindBuild(), runningFindBuild(), clients, CONTENT_SOURCE_QUEUE, 0);
      assert.ok(hasIngestConsumer(clients, CONTENT_SOURCE_QUEUE, 0));
      assert.ok(!hasIngestConsumer(clients, CONTENT_SOURCE_QUEUE, 1));
      assert.ok(!hasIngestConsumer(clients));
      const jobs = await Promise.all(
        arms.flatMap(({ id }, arm) =>
          Array.from({ length: 4 }, () =>
            queue.add('process', { arm }, { jobId: contentSourceProcessingJobId(id) }),
          ),
        ),
      );
      await Promise.all(jobs.map((job) => job.waitUntilFinished(events, 15000)));
      assert.deepEqual(await Promise.all(arms.map((a) => a.verify())), [3, 9]);
      assert.equal(await queue.getCompletedCount(), 2);
    } finally {
      await worker.close();
      await events.close();
      await queue.close();
    }
  });
