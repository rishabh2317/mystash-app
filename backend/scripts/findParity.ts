import assert from 'node:assert/strict';
import { originalFind, pushed } from './findBaseline';
import { runProgressiveExtract, type ProgressiveExtractRuntime } from '../src/stages/progressiveExtract';
import { buildFindVideoRequest } from '../src/providers/video/geminiRequest';
import { findings } from '../src/providers/video/geminiFindVideo';
import { videoVersion } from '../src/stages/findVideoPolicy';
import type { SupabaseClient } from '@supabase/supabase-js';

async function main() {
  const original = originalFind();
  for (const scope of [
    { products: true, places: true },
    { products: true, places: false },
    { products: false, places: true },
  ]) {
    const args = ['abcdefghijk', scope, 'Example context'] as const;
    assert.deepEqual(buildFindVideoRequest(...args), original.request.buildFindVideoRequest(...args));
  }
  for (const description of ['', 'Food spots in Paris', 'restaurant #ootd', 'Food spots and outfits']) {
    for (const scope of ['both', 'products', 'places']) {
      for (const arm of ['original', 'v1', 'v2'] as const) {
        const extract = arm === 'original' ? original.extract.runProgressiveExtract : runProgressiveExtract;
        const parse = arm === 'original' ? original.video.findings : findings;
        const visual = parse([
          {
            kind: 'product',
            item: 'sage green floral dress',
            seconds: 7,
            visibleEvidence: 'sage green floral dress',
            inscription: '',
            inscriptionLocation: '',
            landmarkFeatures: [],
            brand: '',
            model: '',
            colour: 'sage green',
            material: '',
          },
        ]);
        const branches = { products: scope !== 'places', places: scope !== 'products' };
        const runtime: ProgressiveExtractRuntime = {
          context: async () => ({
            title: '',
            description,
            creator: '',
            transcript: '',
            descriptionSource: 'none',
            thumbnailUrl: null,
          }),
          readCache: async () => null,
          writeCache: async () => 'fixture',
          workDir: async () => '/no-files',
          video: {
            name: 'fixture',
            download: async () => {
              throw Error('unexpected download');
            },
            cleanup: async () => {},
          },
          videoRecovery: () => async () => ({
            replayed: true,
            visual: branches.products ? visual : { products: [], places: [] },
          }),
          reasoner: {
            name: 'fixture',
            reason: async () => ({ products: [], places: [], meta: { provider: 'fixture', durationMs: 0 } }),
          },
        };
        const run = () =>
          extract(
            {
              admin: {} as SupabaseClient,
              platform: 'youtube',
              externalVideoId: 'abcdefghijk',
              sourceUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
              cacheScope: 'user-import',
              branches,
              correlationId: 'fixture',
              traceId: 'fixture',
            },
            runtime,
          );
        const result = await (arm === 'original' ? run() : videoVersion.run(arm, run));
        assert.ok(result.kind === 'ok');
        assert.deepEqual(
          result.products.map((p) => p.name),
          branches.products ? ['sage green floral dress'] : [],
          arm + ' ' + scope + ' ' + description,
        );
      }
    }
  }
  console.log('PASS 36 caption and scope cases, pinned ' + pushed + ', refined v1 and v2');
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
