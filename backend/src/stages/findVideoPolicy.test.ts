import { it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  assignedVersion,
  budgetedClipSeconds,
  complete,
  transcriptWindows,
  videoBudget,
  videoVersion,
  type VideoCoverage,
} from './findVideoPolicy';
import { parseSpeech, usableCaptions } from '../media/findSpeech';
import { runProgressiveExtract, type ProgressiveExtractRuntime } from './progressiveExtract';
import { discoveryDestination } from '../shopping/discoveryDestination';
import { withOperation } from '../finops/meter';
import { importExtractionVersion } from '../user-import/ImportProgressRepository';
import type { ProductCandidate } from '../domain/types';

const cfg = {
  admin: {} as SupabaseClient,
  platform: 'youtube',
  externalVideoId: 'abcdefghijk',
  sourceUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
  cacheScope: 'user-import',
  correlationId: 'replay',
  traceId: 'replay',
  branches: { products: true, places: true },
};
function fixture() {
  const events: string[] = [];
  const frames = [{ index: 0, timestampMs: 95000, storagePath: 'fixture' }];
  const runtime: ProgressiveExtractRuntime = {
    context: async () => ({
      title: 'Top 3 picks - Found Nike Mind 001 Teal Green in Hong Kong and Copped it',
      creator: '',
      description: '',
      descriptionSource: 'none',
      transcript: '',
      thumbnailUrl: null,
    }),
    readCache: async (_, v) => {
      events.push(String(v.scope));
      return null;
    },
    writeCache: async (_, v) => {
      events.push('write:' + v.scope);
      return 'fixture';
    },
    reasoner: {
      name: 'recording',
      async reason({ context }) {
        const products: ProductCandidate[] = [];
        if (!context.media && !context.transcript.text)
          products.push({
            name: 'Nike Mind 001 Teal Green',
            brand: 'Nike',
            model: 'Mind 001',
            category: 'footwear',
            sources: ['METADATA'],
            confidence: 0.99,
            evidence: 'Product named in the title',
          });
        if (context.transcript.text.includes('Casio A168'))
          products.push({
            name: 'Casio A168',
            brand: 'Casio',
            model: 'A168',
            category: 'fashion',
            sources: ['TRANSCRIPT'],
            confidence: 0.96,
            evidence: 'Casio A168',
          });
        return { products, places: [], meta: { provider: 'fixture', durationMs: 0 } };
      },
    },
    workDir: async () => '/no-files',
    video: {
      name: 'fixture',
      download: async () => {
        events.push('download');
        return { localPath: 'fixture', durationMs: 120000 };
      },
      cleanup: async () => {},
    },
    transcribe: async () => {
      events.push('speech');
      return {
        state: 'transcribed',
        language: 'hi',
        cues: [{ text: 'मेरी घड़ी Casio A168', startMs: 94000, endMs: 97000 }],
      };
    },
    adaptiveFrames: async () => ({ durationMs: 120000, frames }),
    moreFrames: async () => [],
    upload: async (_, v) => ({ ...v, objectPaths: [], sha256s: [] }),
    media: {
      name: 'fixture',
      async analyze() {
        return {
          frames,
          scene: { label: 'room', confidence: 1 },
          activities: [],
          ocr: [],
          logos: [],
          providerMeta: {},
          objects: [
            {
              label: 'dress',
              confidence: 0.92,
              frameIndex: 0,
              timestampMs: 95000,
              attributes: { colour: 'sage green', style: 'floral' },
            },
          ],
        };
      },
    },
  };
  return { runtime, events };
}

it('same input in concurrent versions isolates cache, speech, fallback and text-only baseline', async () => {
  const a = fixture(),
    b = fixture();
  const [v1, v2] = await Promise.all([
    videoVersion.run('v1', () => runProgressiveExtract(cfg, a.runtime)),
    videoVersion.run('v2', () => runProgressiveExtract(cfg, b.runtime)),
  ]);
  assert.equal(v1.kind === 'ok' && v1.finalStage, 'stage1');
  assert.deepEqual(a.events, ['user-import', 'write:user-import']);
  assert.equal(v2.kind, 'ok');
  if (v2.kind !== 'ok') return;
  assert.ok(v2.products.some((p) => p.model === 'Mind 001'));
  assert.ok(v2.products.some((p) => p.model === 'A168'));
  assert.ok(b.events.includes('speech'));
  assert.notEqual(b.events[0], a.events[0]);
  const dress = v2.products.find((p) => p.name === 'sage green floral dress')!;
  assert.ok(dress);
  assert.equal(dress.merchantUrl, undefined);
  assert.equal(typeof dress.evidence === 'object' && dress.evidence.identification?.kind, 'possible');
  assert.equal(discoveryDestination({ name: dress.name, country: 'IN' })?.kind, 'retailer_search');
  assert.notEqual(importExtractionVersion(), videoVersion.run('v2', importExtractionVersion));
});

it('covers long transcripts, including the omitted quarter and Unicode boundary', () => {
  const cues = Array.from({ length: 1000 }, (_, i) => ({
    text:
      i === 251
        ? 'Saffron Cafe Northgate model ZZZ951'
        : 'video caption number ' + i + ' something else here',
    startMs: i * 1000,
  }));
  const text = cues.map((c) => c.text).join(' ');
  const chunks = [...transcriptWindows(text, cues)];
  assert.ok(chunks.some((c) => c.text.includes('ZZZ951')));
  assert.equal(new Set(chunks.flatMap((c) => c.cues)).size, 1000);
  assert.ok(chunks.every((c) => c.text.length <= 12000 && c.cues.length <= 150));
  const parts = [...transcriptWindows('😀'.repeat(13000))];
  assert.ok(parts.every((p) => !p.text.includes('�') && p.text.length % 2 === 0));
});

it('no paid transcription or duplicate audio pass with well-timed captions', async () => {
  const { runtime, events } = fixture();
  const original = await runtime.context!();
  const cues = Array.from({ length: 60 }, (_, i) => ({
    startMs: i * 2000,
    endMs: (i + 1) * 2000,
    text: 'useful words',
  }));
  runtime.context = async () => ({ ...original, transcript: cues.map((c) => c.text).join(' '), cues });
  assert.equal(usableCaptions(cues.slice(0, 8), 120000), false);
  const result = await videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
  assert.equal(result.kind === 'ok' && result.coverage?.speech, 'captions');
  assert.equal(events.includes('speech'), false);
});

it('missing audio or visual failure retains earlier discoveries and never caches partial work', async () => {
  const { runtime, events } = fixture();
  runtime.adaptiveFrames = async () => {
    throw Error('decode unavailable');
  };
  const result = await videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.equal(complete(result.coverage!), false);
  assert.equal(
    events.some((e) => e.startsWith('write:')),
    false,
  );
  assert.ok(result.products.some((p) => p.model === 'A168'));
  assert.ok(result.products.some((p) => p.model === 'Mind 001'));
});

it('Whisper rejects invalid timestamps and non-speech', () => {
  const actual = parseSpeech(
    {
      result: { language: 'hi' },
      transcription: [
        { text: '[Music]', offsets: { from: 0, to: 500 } },
        { text: 'bad', offsets: { from: -1, to: 0 } },
        { text: 'घड़ी', offsets: { from: 600, to: 2000 } },
      ],
    },
    1500,
  );
  assert.deepEqual(actual, {
    state: 'transcribed',
    language: 'hi',
    cues: [{ text: 'घड़ी', startMs: 600, endMs: 1500 }],
  });
});

it('both mode consistently pins a source, with independent cohorts', () => {
  const prior = process.env.FIND_VIDEO_VERSION,
    percent = process.env.FIND_V2_PERCENT;
  try {
    process.env.FIND_VIDEO_VERSION = 'both';
    process.env.FIND_V2_PERCENT = '50';
    const assigned = Array.from({ length: 100 }, (_, i) => assignedVersion(String(i)));
    assert.equal(new Set(assigned).size, 2);
    assert.equal(assigned[0], assignedVersion('0'));
  } finally {
    if (prior === undefined) delete process.env.FIND_VIDEO_VERSION;
    else process.env.FIND_VIDEO_VERSION = prior;
    if (percent === undefined) delete process.env.FIND_V2_PERCENT;
    else process.env.FIND_V2_PERCENT = percent;
  }
});

it('metering fails closed and rejects an estimate larger than remaining quote', async () => {
  const previous = process.env.FINOPS_METERING_ENABLED;
  process.env.FINOPS_METERING_ENABLED = 'true';
  try {
    const calls: unknown[] = [];
    const db = {
      rpc: (_: string, args: unknown) => {
        calls.push(args);
        return { abortSignal: async () => ({ data: 10, error: null }) };
      },
    } as unknown as SupabaseClient;
    const coverage = { declined: 0 } as VideoCoverage;
    await withOperation(
      { id: 'fixture', kind: 'find', action: 'extract' },
      async () => {
        assert.equal(await videoBudget(db, coverage)('visual'), false);
        const offline = {
          rpc: () => {
            throw Error('offline');
          },
        } as unknown as SupabaseClient;
        assert.equal(await videoBudget(offline, coverage)('text'), false);
      },
      0,
      { admit: async () => {}, start: async () => {}, finish: async () => {} },
    );
    assert.deepEqual(calls, [{ p_op: 'fixture' }]);
    assert.equal(coverage.declined, 2);
  } finally {
    if (previous === undefined) delete process.env.FINOPS_METERING_ENABLED;
    else process.env.FINOPS_METERING_ENABLED = previous;
  }
});

it('partial frame decode is never promoted to full coverage', async () => {
  const { runtime, events } = fixture();
  const original = runtime.adaptiveFrames!;
  runtime.adaptiveFrames = async (args) => ({ ...(await original(args)), requestedFrames: 32 });
  const result = await videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
  assert.equal(result.kind === 'ok' && result.coverage?.visual, 'partial');
  assert.equal(
    events.some((e) => e.startsWith('write:')),
    false,
  );
});

it('reserves the final dispatch for visual coverage on long transcripts', async () => {
  const coverage = { declined: 0 } as VideoCoverage;
  const admit = videoBudget({} as SupabaseClient, coverage, true);
  for (let i = 0; i < 9; i++) assert.equal(await admit('text'), true);
  assert.equal(await admit('text'), false);
  assert.equal(await admit('visual'), true);
  assert.equal(await admit('deep'), false);
  assert.equal(coverage.declined, 2);
});

it('avoids all video work on a complete, grounded title and caches the evidence', async () => {
  const { runtime, events } = fixture();
  const context = runtime.context!;
  runtime.context = async () => ({ ...(await context()), title: 'Nike Mind 001 Teal Green' });
  const result = await videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
  assert.equal(result.kind === 'ok' && result.coverage?.route, 'metadata');
  assert.equal(events.includes('download'), false);
  assert.ok(events.some((e) => e.startsWith('write:')));
});

function footage(title: string, description = '', object = 'dress') {
  const { runtime, events } = fixture();
  runtime.context = async () => ({
    title,
    description,
    creator: '',
    descriptionSource: 'none',
    transcript: '',
    thumbnailUrl: null,
  });
  runtime.transcribe = async () => ({ state: 'silent', cues: [] });
  runtime.reasoner!.reason = async () => ({
    products: [],
    places: [],
    meta: { provider: 'fixture', durationMs: 0 },
  });
  runtime.moreFrames = async ({ timestampsMs }) =>
    timestampsMs.map((timestampMs, index) => ({ index, timestampMs, storagePath: 'fixture' }));
  const analyze = runtime.media!.analyze;
  runtime.media!.analyze = async (input) => {
    const media = await analyze(input);
    return { ...media, frames: input.frames, objects: media.objects.map((o) => ({ ...o, label: object })) };
  };
  return { runtime, events };
}

it('keeps a visual discovery despite a conflicting venue caption and never caches disputed emptiness', async () => {
  for (const title of ['', 'Food spots in Paris', 'My restaurant vlog', 'Best Food Spots in Amsterdam']) {
    const { runtime } = footage(title);
    const result = await videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
    assert.ok(result.kind === 'ok');
    assert.ok(
      result.products.some((p) => p.name === 'sage green floral dress'),
      title,
    );
  }
  const { runtime, events } = footage('Food spots in Paris', '', 'chair');
  const result = await videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
  assert.ok(result.kind === 'ok');
  assert.equal(result.products.length, 0);
  assert.equal(result.coverage?.route, 'partial');
  assert.equal(
    events.some((e) => e.startsWith('write:')),
    false,
  );
});

it('does not promote an ad to a verified offer or settle before looking at the footage', async () => {
  const { runtime, events } = fixture();
  runtime.context = async () => ({
    title: 'Nike Mind 001 Teal Green',
    description: '#ad use code SAVE',
    creator: '',
    descriptionSource: 'none',
    transcript: '',
    thumbnailUrl: null,
  });
  runtime.transcribe = async () => ({ state: 'silent', cues: [] });
  const result = await videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
  assert.ok(result.kind === 'ok');
  assert.equal(result.coverage?.caption, 'promotion');
  assert.equal(events.includes('download'), true);
  const row = result.products.find((p) => p.model === 'Mind 001');
  assert.ok(row && typeof row.evidence === 'object');
  assert.equal(row.evidence.identification?.kind, 'possible');
  assert.ok(!row.merchantUrl);
});

it('does not cache a clip with declined or unfinished text windows', () => {
  const report: VideoCoverage = {
    version: 'v2',
    requested: cfg.branches,
    satisfied: cfg.branches,
    speech: 'unknown',
    visual: 'clip',
    durationMs: 10000,
    frames: 0,
    windows: 2,
    processed: 2,
    declined: 0,
    truncated: false,
    route: 'gemini',
  };
  assert.ok(complete(report));
  assert.ok(!complete({ ...report, processed: 1 }));
  assert.ok(!complete({ ...report, declined: 1 }));
});

it('keeps user scopes authoritative for contradictory visual evidence', async () => {
  for (const products of [true, false]) {
    const { runtime } = footage('Food spots in Paris');
    const result = await videoVersion.run('v2', () =>
      runProgressiveExtract({ ...cfg, branches: { products, places: !products } }, runtime),
    );
    assert.ok(result.kind === 'ok');
    assert.equal(result.products.length > 0, products);
    assert.equal(result.places.length, 0);
  }
});

it('keeps valid results on cache write failure without suppressing metering failures', async () => {
  const { runtime } = fixture();
  const context = runtime.context!;
  runtime.context = async () => ({ ...(await context()), title: 'Nike Mind 001 Teal Green' });
  const run = () => videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
  runtime.writeCache = async () => {
    throw Error('unavailable');
  };
  const result = await run();
  assert.ok(result.kind === 'ok' && result.products.length === 1);
  runtime.writeCache = async () => {
    throw Error('FinOps unavailable');
  };
  await assert.rejects(run, /FinOps/);
});

it('filters combined hits by request and falls through an empty branch to its scoped cache', async () => {
  const { runtime } = fixture();
  const context = runtime.context!;
  runtime.context = async () => ({ ...(await context()), title: 'Nike Mind 001 Teal Green' });
  let saved: Parameters<NonNullable<typeof runtime.writeCache>>[1] | undefined;
  runtime.writeCache = async (_, payload) => {
    saved = payload;
    return 'cache';
  };
  await videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
  assert.ok(saved);
  const payload = saved;
  const venue = {
    name: 'Villa',
    category: null,
    locality: null,
    city: 'Paris',
    region: null,
    country: null,
    mentionedAddress: null,
    confidence: 0.9,
    sources: ['VISION' as const],
    evidence: {},
  };
  const queries: string[] = [];
  runtime.readCache = async (_, key) => {
    queries.push(key.scope!);
    return {
      cacheKey: 'cache',
      payload: { ...payload, places: key.scope?.endsWith('-places') ? [venue] : [] },
    };
  };
  const run = (products: boolean) =>
    videoVersion.run('v2', () =>
      runProgressiveExtract({ ...cfg, branches: { products, places: !products } }, runtime),
    );
  const onlyPlaces = await run(false);
  assert.ok(onlyPlaces.kind === 'ok' && onlyPlaces.cacheHit);
  assert.equal(queries.length, 2);
  assert.equal(onlyPlaces.products.length, 0);
  assert.equal(onlyPlaces.places[0]?.name, 'Villa');
  assert.equal(onlyPlaces.coverage?.requested.products, false);
  runtime.readCache = async () => ({ cacheKey: 'cache', payload: { ...payload, places: [venue] } });
  const onlyProducts = await run(true);
  assert.ok(onlyProducts.kind === 'ok' && onlyProducts.cacheHit);
  assert.equal(onlyProducts.products.length, 1);
  assert.equal(onlyProducts.places.length, 0);
});

it('retains full sample density and limits extensions to the current allowance', () => {
  assert.equal(budgetedClipSeconds(92, 9000, 5500), 92);
  assert.equal(budgetedClipSeconds(92, 6000, 5500), 60);
  assert.equal(budgetedClipSeconds(300, 30000, 5500), 180);
});

it('keeps generic clip findings partial on a named-device comparison when local recovery fails', async () => {
  const { runtime, events } = fixture();
  runtime.context = async () => ({
    title: 'Best wireless headphones',
    description: '',
    descriptionSource: 'none',
    creator: '',
    thumbnailUrl: null,
    transcript: '',
  });
  runtime.reasoner = {
    name: 'fixture',
    reason: async () => ({ products: [], places: [], meta: { provider: 'fixture', durationMs: 1 } }),
  };
  runtime.videoRecovery = () => async () => ({
    visual: {
      products: [
        {
          name: 'green headphones',
          category: 'audio',
          sources: ['VISION'],
          confidence: 0.7,
          brand: null,
          model: null,
          evidence: 'green headphones',
        },
      ],
      places: [],
    },
  });
  runtime.video!.download = async () => {
    events.push('recovery');
    throw Error('download unavailable');
  };
  const result = await videoVersion.run('v2', () => runProgressiveExtract(cfg, runtime));
  assert.ok(result.kind === 'ok');
  assert.ok(events.includes('recovery'));
  assert.equal(result.products[0]?.name, 'green headphones');
  assert.equal(result.coverage?.route, 'partial');
  assert.equal(result.coverage?.satisfied?.products, false);
  assert.ok(!events.some((e) => e.startsWith('write:')));
});
