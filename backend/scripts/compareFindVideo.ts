/**
 * Paired extraction or opt-in v2 merchant verification. Live runs incur provider costs.
 * Background receipts and merchant caches only. No user admission or Stash fan-out.
 */
import { replayMerchants } from './findMerchantReplay';
import { analyzeFindVideo, downloadOrRecover } from '../src/providers/video/geminiFindVideo';
import { randomUUID } from 'node:crypto';
import { createSupabaseAdmin } from '../src/supabase';
import { meteringEnabled, withOperation } from '../src/finops/meter';
import { parseSupportedVideoUrl } from '../src/pipeline/sourceIdentity';
import { videoVersion, videoLimit, type VideoVersion } from '../src/stages/findVideoPolicy';
import { runProgressiveExtract } from '../src/stages/progressiveExtract';
import { getPipelineConfig } from '../src/config/pipelineConfig';
import { limitProductsForUserImport } from '../src/content-source/processing/mapCandidates';
import { dropProductsMatchingKeptPlaces } from '../src/place/dropProductsMatchingKeptPlaces';
import { assertFindSchema } from '../src/user-import/find/schema';

import { originalFind, pushed } from './findBaseline';
import { runningFindBuild } from '../src/user-import/find/release';

async function main() {
  if (!meteringEnabled() || process.env.FIND_COMPARE_LIVE !== 'true')
    throw Error(
      'Live comparison uses paid providers. Set FIND_COMPARE_LIVE=true and FINOPS_METERING_ENABLED=true.',
    );
  const identity = parseSupportedVideoUrl(process.argv[2] ?? '');
  if (!identity) throw Error('Supply one public YouTube or Instagram video URL.');
  const merchants = process.argv.includes('--merchants');
  if (merchants && !process.argv.includes('--v2-only'))
    throw Error('Use --v2-only for current merchant replay');
  const original =
    process.argv.includes('--v2-only') || process.argv.includes('--policy-only') ? undefined : originalFind();
  const workspace = runningFindBuild();
  const db = createSupabaseAdmin();
  await assertFindSchema(db);
  const check = await db.rpc('find_video_remaining_micros', { p_op: randomUUID() });
  if (check.error) throw Error('Apply Find v2 migration before benchmarking.');
  const pair = randomUUID();
  async function run(version: VideoVersion) {
    const baseline = version === 'v1' ? original : undefined;
    const measure = baseline?.meter.withOperation ?? withOperation;
    const extract = baseline?.extract.runProgressiveExtract ?? runProgressiveExtract;
    const recover = baseline?.video.downloadOrRecover ?? downloadOrRecover;
    const analyze = baseline?.video.analyzeFindVideo ?? analyzeFindVideo;
    const limit = baseline?.map.limitProductsForUserImport ?? limitProductsForUserImport;
    const dedupe = baseline?.places.dropProductsMatchingKeptPlaces ?? dropProductsMatchingKeptPlaces;
    const config = baseline?.config.getPipelineConfig ?? getPipelineConfig;
    const op = randomUUID(),
      started = performance.now();
    let merchantResults: Awaited<ReturnType<typeof replayMerchants>> | undefined;
    let firstMs: number | undefined;
    const result = await videoVersion
      .run(version, () =>
        measure(
          { id: op, kind: 'background', sourceType: identity!.platform, action: 'find_compare_' + version },
          async () => {
            const output = await extract(
              {
                admin: db,
                correlationId: op,
                traceId: pair,
                platform: identity!.platform,
                externalVideoId: identity!.externalId,
                sourceUrl: identity!.canonicalUrl,
                cacheScope: 'user-import',
                onEvidence: (snapshot) => {
                  if (snapshot.products.length || snapshot.places.length)
                    firstMs ??= Math.round(performance.now() - started);
                },
              },
              {
                // No import lease exists for a benchmark. Use an isolated, single-use grant.
                videoRecovery: (_db, _source, id, scope, allowed, context, policy) => {
                  const key = process.env.GEMINI_API_KEY;
                  if (
                    process.env.FIND_GEMINI_YOUTUBE_FALLBACK !== 'true' ||
                    (!key && process.env.FIND_GEMINI_REGIONAL_WORKER !== 'true')
                  )
                    return;
                  return (download) =>
                    recover(
                      download,
                      async (action) => ({ action: action === 'start' ? 'download' : action }),
                      () => analyze(id, scope, key ?? '', context, policy?.seconds),
                      scope,
                      allowed,
                      policy,
                    );
                },
                readCache: async () => null,
                writeCache: async () => 'isolated',
                upload: async (_, batch) => ({ frames: batch.frames, objectPaths: [], sha256s: [] }),
              },
            );
            if (merchants && output.kind === 'ok') {
              merchantResults = await replayMerchants(
                db,
                op,
                limit(dedupe(output.products, output.places), videoLimit),
              );
            }
            return output;
          },
        ),
      )
      .catch(() => undefined);
    if (!result) process.exitCode = 1;
    const ms = Math.round(performance.now() - started);
    const { data, error } = await db
      .from('finops_attempt_costs')
      .select('provider,stage,duration_ms,units,counters,gross_usd,complete')
      .eq('operation_id', op);
    if (error || !data) throw Error('Unable to verify comparison receipts');
    const external = data.filter((r) => r.provider !== 'local');
    const priced = external.filter((r) => r.complete && r.gross_usd != null);
    const unpriced = external.length - priced.length;
    const verifiedUsd = priced.reduce((sum, r) => sum + Number(r.gross_usd), 0);
    const recordedTokens = external.reduce(
      (total, r) =>
        total +
        Object.entries(r.units ?? {}).reduce(
          (sum, [key, n]) =>
            /^(?:input|cached|output|direct_video_input_(?:audio|video|image|text))$/.test(key)
              ? sum + Number(n)
              : sum,
          0,
        ),
      0,
    );
    const products =
      result?.kind === 'ok'
        ? limit(
            dedupe(result.products, result.places),
            version === 'v2' ? videoLimit : config().maxProductsPerImport,
          )
        : [];
    return {
      version,
      op,
      ms,
      merchantResults,
      firstEvidenceMs: firstMs ?? null,
      revision: baseline ? pushed : workspace,
      result: result?.kind ?? 'failed',
      products: products.map((p) => p.name),
      places: result?.kind === 'ok' ? result.places.map((p) => p.name) : [],
      placeContext:
        result?.kind === 'ok'
          ? result.places.map((p) => ({
              name: p.name,
              locality: p.locality,
              city: p.city,
              branch: p.evidence.branch,
              sources: p.sources,
            }))
          : [],
      coverage: result?.kind === 'ok' ? result.coverage : undefined,
      attempts: external.length,
      unpriced,
      verifiedUsd,
      recordedTokens,
      grossUsd: unpriced || !result ? null : verifiedUsd,
      stages: data.map(({ provider, stage, duration_ms, units, counters }) => ({
        provider,
        stage,
        duration_ms,
        units,
        counters,
      })),
    };
  }
  // Alternate ordering across independent pairs, avoid simultaneous provider bursts.
  const order: VideoVersion[] = parseInt(pair[0], 16) % 2 ? ['v1', 'v2'] : ['v2', 'v1'];
  for (const version of order) {
    if (process.argv.includes('--v2-only') && version === 'v1') continue;
    try {
      console.log(JSON.stringify({ pair, ...(await run(version)) }));
    } catch {
      console.error(JSON.stringify({ pair, version, error: 'comparison_failed' }));
      process.exitCode = 1;
    }
  }
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => process.exit(process.exitCode ?? 0));
