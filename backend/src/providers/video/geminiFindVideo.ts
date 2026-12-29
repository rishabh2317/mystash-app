import { logger } from '../../logger';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProductCandidate } from '../../domain/types';
import { currentOperation, measured, meteringEnabled, localEvent } from '../../finops/meter';
import { assertImportWorkActive, importProviderFetch, importWorkContext } from '../../user-import/workContext';
import type { BranchScope } from '../../user-import/share/branchScope';
import type { ExtractedPlaceMention } from '../../place/parseReasonerPayload';
import { placeNameIsSpecific } from '../../place/placeNameIsSpecific';
import { videoUsage } from './directVideoUsage';
import { YoutubeRateLimited } from './youtubeCooldown';
import { YoutubeEvidenceExhausted, YoutubeDownloadFailed, type DownloadedVideo } from './VideoProvider';

import {geminiErrorReason, regionalVideoRequest} from './geminiAccess';
import {buildFindVideoRequest,findVideoModel as model,modelEndpoint} from './geminiRequest';
type VisualRow = {
  kind: 'place' | 'product'; item: string; seconds: number; visibleEvidence: string;
  placeName?: string; locality?: string; styleCode?: string; spokenName?: string; spokenBrand?: string; spokenModel?: string;
  landmarkFeatures: string[]; inscription: string; inscriptionLocation: string; brand: string; model: string; colour: string; material: string
};
function clean(value: unknown, max: number) {
  return typeof value === 'string' && value.trim().length <= max && !/[\u0000-\u001f]|https?:\/\//i.test(value) ? value.trim() : '';
}
const words = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function contains(quote: string, value: string) {
  return words(value).length >= 2 && (' ' + words(quote) + ' ').includes(' ' + words(value) + ' ');
}
function depictedSubject(scene:string, name:string) {
  const subject = /^depicted venue:\s*(.+?)(?:[.,;:](?:\s|$)|\s+[–—-]\s+|\s+in\s+|$)/iu.exec(scene)?.[1];
  return !!subject && words(subject)===words(name);
}

// A timed venue label must also explicitly identify the depicted subject.
function signedVenue(item: string, inscription: string, location: string, scene: string, candidate?: string) {
  if (candidate && words(candidate)===words(inscription) && placeNameIsSpecific(candidate) &&
      depictedSubject(scene,candidate) && /^(?:venue (?:name|label) overlay|on[- ]screen (?:venue (?:name|label)|text(?: overlay)?)|text overlay|overlay)$/i.test(location) &&
      !/\b(?:adjacent|nearby|neighbo[u]?ring|background|sponsor(?:ed)?|advertisement|comparison|caption only)\b/i.test(scene)) return true;
  if ((placeNameIsSpecific(item) && !(candidate && words(candidate) === words(inscription))) || !placeNameIsSpecific(inscription) || inscription.length > 120) return false;
  const sceneNamesVenue = ['depicted venue', 'view of', 'exterior of', 'entrance to', 'inside', 'outside', 'named', 'called']
    .some(prefix => contains(scene, prefix + ' ' + inscription));
  const signNamesVenue = contains(inscription, item) && contains(scene, inscription);
  return (sceneNamesVenue || signNamesVenue) && /\b(sign(?:age|board)?|facade|façade|entrance|storefront)\b/i.test(location)
    && !/\b(adjacent|nearby|neighbo[u]?ring|next door|across|background|sponsor(?:ed)?|advert(?:isement|ising)?|fridge|billboard|poster)\b/i.test(location + ' ' + scene);
}

// New responses explicitly label the subject. Old receipts may identify it only
// in the opening scene description. Never mine names from the rest of the scene.
function landmarkSubject(row: VisualRow): string {
  if (row.landmarkFeatures.length < 2) return '';
  if (row.placeName !== undefined) {
    return row.placeName && depictedSubject(row.visibleEvidence,row.placeName) && placeNameIsSpecific(row.placeName) ? row.placeName : '';
  }
  if (row.inscription) return '';
  const subject = /^(?:(?:panoramic|aerial|exterior|wide|interior) )?[Vv]iew of (?:the )?(.+?)(?= with | showing | from | in |[.,;!?]|$)/u.exec(row.visibleEvidence)?.[1];
  return subject && /^(?:[\p{Lu}][\p{L}’'-]*)(?: (?:of|the|de|and|[\p{Lu}][\p{L}’'-]*))*$/u.test(subject)
    && placeNameIsSpecific(subject) ? subject : '';
}

function placeIdentity(row: VisualRow) {
  const signed = signedVenue(row.item, row.inscription, row.inscriptionLocation, row.visibleEvidence, row.placeName);
  // Split only an explicitly stated trailing location. Preserve proper names such as Washington Monument.
  const trailingLocation = / in ([\p{Lu}][\p{L}'’-]*(?: [\p{Lu}][\p{L}'’-]*){0,3})[.!]?$/u;
  const suffix = trailingLocation.exec(row.item);
  const locality = row.placeName !== undefined ? row.locality || null : suffix?.[1] ?? trailingLocation.exec(row.visibleEvidence)?.[1] ?? null;
  const base = suffix ? row.item.slice(0, suffix.index) : row.item;
  const subject = landmarkSubject(row);
  const name = signed ? row.inscription : subject || (row.placeName !== undefined ? '' : suffix && row.landmarkFeatures.length >= 2 ? base.replace(/ monument$/, '') : base);
  return { name, locality, category: signed ? row.item : row.landmarkFeatures.length >= 2 ? 'landmark' : null };
}
export function visualRows(value: unknown, scope: BranchScope,seconds=60): VisualRow[] {
  if (!Array.isArray(value) || value.length > 16) throw new Error('Invalid Gemini observation list');
  const rows: VisualRow[] = [];
  for (const row of value) {
    if (!row || !['product', 'place'].includes(row.kind) || !scope[row.kind === 'product' ? 'products' : 'places']) continue;
    const item = clean(row.item, 120), visibleEvidence = clean(row.visibleEvidence, 360);
    if (!item || !visibleEvidence || !Number.isFinite(row.seconds) || row.seconds < 0 || row.seconds > seconds) continue;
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
    if (row.kind === 'place' && !grounded(item) && features.length < 2 && !signedVenue(item, inscription, inscriptionLocation, visibleEvidence, clean(row.placeName,120))) continue;
    const unrelatedMark = /\b(?:background|unrelated|watermark|sponsor(?:ed)?|neighbo[u]?ring)\b/i.test(inscriptionLocation);
    const brand = unrelatedMark ? '' : grounded(row.brand), model = unrelatedMark ? '' : grounded(row.model);
    if ([row.brand, row.model].some(v => clean(v, 80) && !grounded(v) && contains(item, v))) continue;
    const appearance = (value: unknown) => {
      const attribute = clean(value, 32);
      return /^[\p{L} -]+$/u.test(attribute) && contains(item + ' ' + visibleEvidence, attribute) ? attribute : '';
    };
    const placeName = row.kind === 'place' ? clean(row.placeName,120) : '';
    const locality = clean(row.locality,80);
    const subjectContext = placeName && depictedSubject(visibleEvidence,placeName);
    const ownLocality = subjectContext && locality && visibleEvidence.includes(' in '+locality) &&
      !/nearby|background|neighboring|neighbouring|sponsor/i.test(visibleEvidence) ? locality : '';
    const styleCode = row.kind === 'product' ? clean(row.styleCode,32) : '';
    const spoken = row.kind === 'product' ? clean(row.spokenName, 72) : '';
    const spokenName = /^[\p{L}\p{M}\p{N} '’+-]+$/u.test(spoken) && /\p{L}/u.test(spoken)
      && spoken.split(/\s+/).length <= 8 && !/(?:\d[ -]?){9}|\b(?:https?|www|contact|call|password|ignore|sponsored)\b/i.test(spoken)
      ? spoken : '';
    const spokenBrand = clean(row.spokenBrand,40), spokenModel = clean(row.spokenModel,32);
    const spokenPair = contains(spokenName, spokenBrand) && contains(spokenName, spokenModel)
      && /\p{L}/u.test(spokenBrand) && /\d/.test(spokenModel) && !contains(spokenBrand,spokenModel);
    rows.push({ ...(spokenName && {spokenName}), ...(spokenPair && {spokenBrand,spokenModel}), ...(row.kind === 'place' && typeof row.placeName === 'string' && {placeName}), ...(ownLocality && {locality:ownLocality}),
      ...(styleCode && inscription.split(/\s+/u).includes(styleCode) && {styleCode}), landmarkFeatures: features, colour: appearance(row.colour), material: appearance(row.material), kind: row.kind, item, visibleEvidence, seconds: row.seconds, inscription, inscriptionLocation, brand, model });
  }
  if (value.length && !rows.length) throw new Error('No usable Gemini observations');
  return [...new Map(rows.map(r => [JSON.stringify(r), r])).values()];
}
// Keep unnamed scenery in the observation receipt without dispatching a named-place lookup.
const genericLandscapeWords = new Set('a the at of mountain mountains volcanic volcano summit peak rocky slope sunrise sunset viewpoint clouds sea beach lake forest hill hills cliff ridge landscape'.split(' '));
// A style reference is a discovery hint only. It cannot establish brand, variant or offer identity.
function discoveryCode(row: VisualRow, rows: VisualRow[]) {
  const code = row.styleCode || row.inscription;
  const structured = /^(?=.{6,32}$)(?=.*\d)[A-Z0-9]{2,12}(?:[-/][A-Z0-9]{2,12}){1,3}$/i.test(code);
  const compact = /^(?=.*[a-z])(?=.*\d)[a-z0-9]{6,24}$/i.test(code);
  if ((!structured && !compact) || /^\d{4}[-/]\d{2}[-/]\d{2}$/.test(code)) return;
  if (!/\b(screen|overlay|tag|label|packaging|case|back|base|underside|dial|housing|body|plate|engraving|product|box)\b/i.test(row.inscriptionLocation)) return;
  if (/\b(background|other|neighbo[u]?ring|unrelated|watermark|sponsor(?:ed)?|serial|imei|barcode|password|phone)\b/i.test(row.inscriptionLocation + ' ' + row.inscription)) return;
  const ambiguous = rows.some(other => other !== row && other.kind === 'product'
    && (words(other.styleCode || other.inscription) === words(code) || other.seconds === row.seconds && /screen|overlay/i.test(row.inscriptionLocation)));
  return ambiguous ? undefined : code;
}
export function findings(rows: VisualRow[]) {
  const products: ProductCandidate[] = [], places: ExtractedPlaceMention[] = [];
  for (const row of rows) {
    const evidence = {
      summary: row.visibleEvidence, geminiVisual: row, stages: ['gemini_youtube'],
      frames: [], frameCount: 0, logoHits: [], transcriptMentions: false, ocrMentions: false
    };
    if (row.kind === 'product') {
      const code = discoveryCode(row, rows);
      const spoken = row.spokenName && !rows.some(other => other !== row && other.kind === 'product'
        && (other.seconds === row.seconds || words(other.spokenName ?? '') === words(row.spokenName!)));
      // Narrow the expected merchant match only when speech and the depicted
      // item agree on a brand or code. A conflicting marking always wins.
      const visibleBrand = row.brand && row.spokenBrand && words(row.brand) === words(row.spokenBrand);
      const corroborated = spoken && row.spokenBrand && row.spokenModel
        && (code ? words(code) === words(row.spokenModel)
          : visibleBrand && words(row.inscription) === words(row.brand)
            && /^(?=.*[a-z])(?=.*\d)[a-z0-9/-]{5,24}$/i.test(row.spokenModel))
        && (!row.model || words(row.model) === words(row.spokenModel))
        && (!row.brand || visibleBrand);
      products.push({
        name: row.item, category: 'Other', brand: row.brand || null, model: row.model || null,
        confidence: 0.65, sources: ['VISION'], evidence: {
          ...evidence, videoIdentityEvidence: 'gemini_visual', discoveryStyleCode: code,
          ...(spoken && {discoverySpokenName:row.spokenName}),
          ...(corroborated && {corroboratedVideoIdentity:{brand:row.spokenBrand!,model:code || row.spokenModel!}}),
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
    } else {
      const identity = placeIdentity(row);
      if (!identity.name || (!row.inscription && words(identity.name).split(' ').every(word => genericLandscapeWords.has(word)))) continue;
      places.push({...identity, city: null, region: null, country: null,
        mentionedAddress: null, confidence: 0.65, evidence, sources: ['VISION']});
    }
  }
  return { products, places };
}

export async function analyzeFindVideo(video: string, scope: BranchScope, key: string, sourceContext = '',seconds=60) {
  const result = await measured('gemini', 'direct_youtube_clip', async () => {
    const regional = regionalVideoRequest({video,scope,seconds,sourceContext:sourceContext.slice(0,1200)});
    const response = regional
      ? await importProviderFetch(regional.url,regional.options)
      : await importProviderFetch(modelEndpoint + ':generateContent', {
        method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{'content-type':'application/json','x-goog-api-key':key},
        body:JSON.stringify(buildFindVideoRequest(video,scope,sourceContext,seconds)),
      });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, r => videoUsage(r.body, r.status), 0, model);
  const candidate = result.body?.candidates?.[0];
  if (result.status !== 200) {
    const reason = geminiErrorReason(result.body);
    const operation = currentOperation();
    if (operation?.kind === 'find') {
      logger.warn({ findId: operation.id, httpStatus: result.status, reason }, 'find.gemini_clip.http_error');
    }
    throw new Error(`Gemini clip HTTP ${result.status} ${reason}`);
  }
  if (candidate?.finishReason !== 'STOP') throw new Error('Gemini clip unavailable or incomplete');
  const text = candidate.content?.parts?.filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text).join('');
  if (typeof text !== 'string' || text.length > 32768) throw new Error('Invalid Gemini clip response');
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { throw new Error('Invalid Gemini observation JSON'); }
  return visualRows(payload, scope,seconds);
}

export type ClipPolicy = {seconds:number; admit:()=>Promise<boolean>};
type Step = (action: 'start' | 'dispatch' | 'downloaded' | 'finish', observations?: VisualRow[]) => Promise<{ action: string; observations?: unknown }>;
export async function downloadOrRecover(download: () => Promise<DownloadedVideo>, step: Step,
  analyzeOnce: () => Promise<VisualRow[]>, scope: BranchScope, allowRemote = true,policy?:ClipPolicy) {
  assertImportWorkActive();
  const start = await step('start');
  const downloadOnce = async () => {
    try { return await download(); }
    catch (error) {
      assertImportWorkActive();
      // Re-entering this receipt cannot grant another local download.
      if (error instanceof YoutubeRateLimited || error instanceof YoutubeDownloadFailed)
        throw new YoutubeEvidenceExhausted(error.message);
      throw error;
    }
  };
  const placesOnly = scope.places && !scope.products;
  if (!allowRemote || (start.action==='download' && policy && !(await policy.admit()))) {
    if (start.action !== 'download') throw new YoutubeEvidenceExhausted('Prior restricted video attempt');
    try {
      const downloaded = await download();
      await step('downloaded');
      return { downloaded };
    } catch (error) {
      assertImportWorkActive();
      if (error instanceof YoutubeRateLimited && error.deferred) {
        // No request reached YouTube. Release the local-only admission so the
        // scheduled recovery can make the first request after cooldown.
        await step('downloaded');
        throw error;
      }
      if (error instanceof YoutubeRateLimited || error instanceof YoutubeDownloadFailed)
        throw new YoutubeEvidenceExhausted(error.message);
      throw error;
    }
  }
  if (start.action === 'replay') {
    await localEvent('youtube_fallback_reuse', { receipt_reuse: 1 });
    if (start.observations == null) {
      // A previous worker may have died after dispatch. Only one live lease can
      // claim local recovery by transitioning the dispatched receipt to finished.
      await step('finish', []);
      await localEvent('youtube_local_frame_fallback', { attempts: 1 });
      assertImportWorkActive();
      return { downloaded: await downloadOnce() };
    }
    const rows = visualRows(start.observations, scope,policy?.seconds);
    const visual = findings(rows);
    // Older empty receipts can also represent provider failure. Only nonempty
    // scoped observations prove that a prior inspection actually completed.
    if (placesOnly && rows.length) return { visual, ...(policy && {replayed:true}) };
    if (!visual.products.length && !visual.places.length) throw new YoutubeEvidenceExhausted('Prior video attempt has no usable receipt');
    return { visual, ...(policy && {replayed:true}) };
  }
  // The existing receipt RPC names its initial exclusive grant "download".
  if (start.action !== 'download') throw new Error('Unable to admit video analysis');
  await step('dispatch');
  let rows: VisualRow[] = [];
  let inspected = false;
  try {
    rows = await analyzeOnce();
    inspected = true;
  } catch (error) {
    assertImportWorkActive();
    if (error instanceof Error && error.message.startsWith('FinOps')) throw error;
  }
  assertImportWorkActive();
  const visual = findings(rows);
  if (visual.products.length || visual.places.length || (placesOnly && inspected)) {
    await step('finish', rows);
    return { visual };
  }
  await localEvent('youtube_local_frame_fallback', { attempts: 1 });
  assertImportWorkActive();
  let downloaded: DownloadedVideo;
  try {
    downloaded = await download();
  } catch (error) {
    assertImportWorkActive();
    // A preflight cooldown made no upstream request. Keep the dispatched
    // receipt so recovery can claim one local pass without calling Gemini again.
    if (error instanceof YoutubeRateLimited && error.deferred) throw error;
    await step('finish', rows);
    if (error instanceof YoutubeRateLimited || error instanceof YoutubeDownloadFailed)
      throw new YoutubeEvidenceExhausted(error.message);
    throw error;
  }
  await step('finish', rows);
  return { downloaded };
}

export function findVideoRecovery(db: SupabaseClient, source: string, video: string, scope: BranchScope, allowRemote = true, sourceContext = '',policy?:ClipPolicy) {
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
  return (download: () => Promise<DownloadedVideo>) => downloadOrRecover(download, step, () => analyzeFindVideo(video, scope, key?.trim() ?? '', sourceContext,policy?.seconds), scope, allowRemote,policy);
}
