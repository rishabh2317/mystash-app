import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProductCandidate } from '../../domain/types';
import { currentOperation, measured, meteringEnabled, localEvent } from '../../finops/meter';
import { assertImportWorkActive, importProviderFetch, importWorkContext } from '../../user-import/workContext';
import type { BranchScope } from '../../user-import/share/branchScope';
import type { ExtractedPlaceMention } from '../../place/parseReasonerPayload';
import { videoUsage } from './directVideoUsage';
import { type DownloadedVideo } from './VideoProvider';

import {geminiErrorReason, regionalVideoRequest} from './geminiAccess';
import {buildFindVideoRequest,findVideoModel as model,modelEndpoint} from './geminiRequest';
type VisualRow = {
  kind: 'place' | 'product'; item: string; seconds: number; visibleEvidence: string;
  landmarkFeatures: string[]; inscription: string; inscriptionLocation: string; brand: string; model: string; colour: string; material: string
};
function clean(value: unknown, max: number) {
  return typeof value === 'string' && value.trim().length <= max && !/[\u0000-\u001f]|https?:\/\//i.test(value) ? value.trim() : '';
}
const words = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function contains(quote: string, value: string) {
  return words(value).length >= 2 && (' ' + words(quote) + ' ').includes(' ' + words(value) + ' ');
}
export function visualRows(value: unknown, scope: BranchScope): VisualRow[] {
  if (!Array.isArray(value) || value.length > 16) throw new Error('Invalid Gemini observation list');
  const rows: VisualRow[] = [];
  for (const row of value) {
    if (!row || !['product', 'place'].includes(row.kind) || !scope[row.kind === 'product' ? 'products' : 'places']) continue;
    const item = clean(row.item, 120), visibleEvidence = clean(row.visibleEvidence, 360);
    if (!item || !visibleEvidence || !Number.isFinite(row.seconds) || row.seconds < 0 || row.seconds > 60) continue;
    const inscription = clean(row.inscription, 200), inscriptionLocation = clean(row.inscriptionLocation, 120);
    const grounded = (field: unknown) => {
      const v = clean(field, 80);
      return inscriptionLocation && contains(inscription, v) ? v : '';
    };
    const features: string[] = Array.isArray(row.landmarkFeatures) && row.kind === 'place'
      ? [...new Map<string,string>(row.landmarkFeatures.slice(0,4).map((v:unknown) => {
          const feature = clean(v,160);
          return [words(feature),feature] as [string,string];
        }).filter(([normalized]:[string,string]) => normalized.length >= 6)).values()]
      : [];
    if (row.kind === 'place' && !grounded(item) && features.length < 2) continue;
    const brand = grounded(row.brand), model = grounded(row.model);
    if ([row.brand, row.model].some(v => clean(v, 80) && !grounded(v) && contains(item, v))) continue;
    const appearance = (value: unknown) => {
      const attribute = clean(value, 32);
      return /^[\p{L} -]+$/u.test(attribute) && contains(item + ' ' + visibleEvidence, attribute) ? attribute : '';
    };
    rows.push({ landmarkFeatures: features, colour: appearance(row.colour), material: appearance(row.material), kind: row.kind, item, visibleEvidence, seconds: row.seconds, inscription, inscriptionLocation, brand, model });
  }
  if (value.length && !rows.length) throw new Error('No usable Gemini observations');
  return [...new Map(rows.map(r => [JSON.stringify(r), r])).values()];
}
// Keep unnamed scenery in the observation receipt without dispatching a named-place lookup.
const genericLandscapeWords = new Set('a the at of mountain mountains volcanic volcano summit peak rocky slope sunrise sunset viewpoint clouds sea beach lake forest hill hills cliff ridge landscape'.split(' '));
export function findings(rows: VisualRow[]) {
  const products: ProductCandidate[] = [], places: ExtractedPlaceMention[] = [];
  for (const row of rows) {
    const evidence = {
      summary: row.visibleEvidence, geminiVisual: row, stages: ['gemini_youtube'],
      frames: [], frameCount: 0, logoHits: [], transcriptMentions: false, ocrMentions: false
    };
    if (row.kind === 'product') products.push({
      name: row.item, category: 'Other', brand: row.brand || null, model: row.model || null,
      confidence: 0.65, sources: ['VISION'], evidence: {
        ...evidence, videoIdentityEvidence: 'gemini_visual',
        observation: {
          version: 1, identification: 'partial', visibleName: null, productType: row.item,
          subcategory: null, productLine: null, identifiers: [], attributes: [...(['colour', 'material'] as const).filter(k => row[k]).map(attribute => ({
            attribute, value: row[attribute], origin: 'observed' as const, scope: 'identity' as const, timestampMs: Math.round(row.seconds * 1000)
          })), {
            attribute: 'appearance',
            value: row.visibleEvidence, origin: 'observed', scope: 'descriptive', timestampMs: Math.round(row.seconds * 1000)
          }]
        },
        identification: { version: 1, kind: 'possible', reason: 'merchant_confirmation_required' }
      }
    });
    else if (row.inscription || !words(row.item).split(' ').every(word => genericLandscapeWords.has(word))) places.push({
      name: row.item, category: row.landmarkFeatures.length >= 2 ? 'landmark' : null, locality: null, city: null, region: null, country: null,
      mentionedAddress: null, confidence: 0.65, evidence, sources: ['VISION']
    });
  }
  return { products, places };
}

export async function analyzeFindVideo(video: string, scope: BranchScope, key: string, sourceContext = '') {
  const result = await measured('gemini', 'direct_youtube_clip', async () => {
    const regional = regionalVideoRequest({video,scope,sourceContext:sourceContext.slice(0,1200)});
    const response = regional
      ? await importProviderFetch(regional.url,regional.options)
      : await importProviderFetch(modelEndpoint + ':generateContent', {
        method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{'content-type':'application/json','x-goog-api-key':key},
        body:JSON.stringify(buildFindVideoRequest(video,scope,sourceContext)),
      });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, r => videoUsage(r.body, r.status), 0, model);
  const candidate = result.body?.candidates?.[0];
  if (result.status !== 200) {
    throw new Error(`Gemini clip HTTP ${result.status} ${geminiErrorReason(result.body)}`);
  }
  if (candidate?.finishReason !== 'STOP') throw new Error('Gemini clip unavailable or incomplete');
  const text = candidate.content?.parts?.filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text).join('');
  if (typeof text !== 'string' || text.length > 32768) throw new Error('Invalid Gemini clip response');
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { throw new Error('Invalid Gemini observation JSON'); }
  return visualRows(payload, scope);
}

type Step = (action: 'start' | 'dispatch' | 'downloaded' | 'finish', observations?: VisualRow[]) => Promise<{ action: string; observations?: unknown }>;
export async function downloadOrRecover(download: () => Promise<DownloadedVideo>, step: Step,
  analyzeOnce: () => Promise<VisualRow[]>, scope: BranchScope, allowRemote = true) {
  assertImportWorkActive();
  const start = await step('start');
  if (!allowRemote) {
    if (start.action !== 'download') throw new Error('Prior restricted video attempt');
    const downloaded = await download();
    await step('downloaded');
    return { downloaded };
  }
  if (start.action === 'replay') {
    await localEvent('youtube_fallback_reuse', { receipt_reuse: 1 });
    if (start.observations == null) {
      // A previous worker may have died after dispatch. Only one live lease can
      // claim local recovery by transitioning the dispatched receipt to finished.
      await step('finish', []);
      await localEvent('youtube_local_frame_fallback', { attempts: 1 });
      assertImportWorkActive();
      return { downloaded: await download() };
    }
    const visual = findings(visualRows(start.observations, scope));
    if (!visual.products.length && !visual.places.length) throw new Error('Prior video attempt has no usable receipt');
    return { visual };
  }
  // The existing receipt RPC names its initial exclusive grant "download".
  if (start.action !== 'download') throw new Error('Unable to admit video analysis');
  await step('dispatch');
  let rows: VisualRow[] = [];
  try {
    rows = await analyzeOnce();
  } catch (error) {
    assertImportWorkActive();
    if (error instanceof Error && error.message.startsWith('FinOps')) throw error;
  }
  assertImportWorkActive();
  await step('finish', rows);
  const visual = findings(rows);
  if (visual.products.length || visual.places.length) return { visual };
  await localEvent('youtube_local_frame_fallback', { attempts: 1 });
  assertImportWorkActive();
  return { downloaded: await download() };
}

export function findVideoRecovery(db: SupabaseClient, source: string, video: string, scope: BranchScope, allowRemote = true, sourceContext = '') {
  const op = currentOperation(), work = importWorkContext.getStore(), key = process.env.GEMINI_API_KEY;
  if (process.env.FIND_GEMINI_YOUTUBE_FALLBACK !== 'true' || (!key && process.env.FIND_GEMINI_REGIONAL_WORKER !== 'true') || !meteringEnabled() ||
    op?.kind !== 'find' || work?.sourceId !== source || !/^[A-Za-z0-9_-]{11}$/.test(video) || !(scope.products || scope.places)) return;
  const step: Step = async (action, observations) => {
    assertImportWorkActive();
    const { data, error } = await db.rpc('find_youtube_video_step', {
      p_import: op.id, p_source: source,
      p_attempt: work.attemptId, p_step: action, p_observations: observations ?? null
    });
    if (error || !data) throw new Error('Find video receipt unavailable');
    return data;
  };
  return (download: () => Promise<DownloadedVideo>) => downloadOrRecover(download, step, () => analyzeFindVideo(video, scope, key?.trim() ?? '', sourceContext), scope, allowRemote);
}
