import { observationFromEvidence } from '../../product-observation/contract';
import type { ContentSourceProductRecord } from '../domain/types';

/**
 * Resolver decisions that may become a Stash product.
 * Anything else — including weak identity, AI fallback, empty search, and
 * specificity rejection — must stay unbound.
 */
export const ATTACHABLE_USER_DECISIONS = new Set([
  'local_hit',
  'created_verified',
  'updated_verified',
  'created_metadata_only',
  'updated_metadata_only',
]);

const VIDEO_EVIDENCE_SOURCES = new Set(['TRANSCRIPT', 'OCR', 'LOGO', 'METADATA']);

export function isAttachableUserDecision(decision: string | null | undefined): boolean {
  return typeof decision === 'string' && ATTACHABLE_USER_DECISIONS.has(decision);
}

/** Recover a lookup-only lead from stored package evidence, including older Finds. */
export function packageLookupCandidate(product: ContentSourceProductRecord): ContentSourceProductRecord {
  if (product.evidence.imageIdentityEvidence || !product.sources.includes('VISION')) return product;
  const words = (value: string) => value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
  const brand = words(product.brand ?? '');
  const logos = product.evidence.logoHits;
  if (!brand || !Array.isArray(logos) || !logos.some(logo => typeof logo === 'string' && words(logo) === brand)) return product;
  const observation = observationFromEvidence(product.evidence);
  const label = words(observation?.visibleName ?? observation?.subcategory ?? '');
  const title = ' ' + words(product.name) + ' ';
  if (!label || label === brand || !title.includes(' ' + label + ' ') || !title.includes(' ' + brand + ' ')) return product;
  const quantities = observation?.attributes.filter(a => a.attribute === 'net_quantity') ?? [];
  if (quantities.length !== 1 || quantities[0].origin !== 'source_text' || !quantities[0].normalized || quantities[0].normalized.amount <= 0) return product;
  return {...product, evidence: {...product.evidence, imageIdentityEvidence: 'package_label_lookup'}};
}

export function imageListingOnly(product: ContentSourceProductRecord): boolean {
  return ['visual_hypothesis', 'identifier_only', 'package_label_lookup'].includes(String(product.evidence.imageIdentityEvidence));
}

/**
 * Video reasoner output is a hypothesis. It may be resolved only when some
 * non-vision source named the product. A merchant page extracted only by the
 * GPT fallback is not evidence enough to resolve.
 */
export function hypothesisMayResolve(product: ContentSourceProductRecord, privateImage = false): boolean {
  const identification = product.evidence?.identification as { kind?: string } | undefined;
  const reason = (product.evidence?.identification as { reason?: string } | undefined)?.reason;
  if (!privateImage && (reason === 'generation_conflict' || reason === 'unconfirmed_clip_identity')) return false;
  if (!privateImage && ['identifier_only','gemini_visual'].includes(String(product.evidence?.videoIdentityEvidence))) return true;
  if (privateImage && product.evidence.imageIdentityEvidence === 'package_label_lookup') return true;
  if (identification?.kind === 'possible') return false;
  if (product.extractionMethod === 'merchant_enrichment') {
    return product.evidence?.identitySource !== 'tavily_gpt';
  }
  if (privateImage) {
    return product.evidence?.imageIdentityEvidence === 'identifier_only' || product.evidence?.imageIdentityEvidence === 'grounded_name'
      || product.evidence?.imageIdentityEvidence === 'visible_identifier'
      || product.evidence?.imageIdentityEvidence === 'visual_brand'
      || product.evidence?.imageIdentityEvidence === 'visual_hypothesis'
      || product.sources.includes('OCR');
  }
  return product.sources.some((source) => VIDEO_EVIDENCE_SOURCES.has(source));
}

export function unresolvedReason(p:ContentSourceProductRecord){
  const identity=p.evidence?.identification as {reason?:string;kind?:string}|undefined;
  if(identity?.reason && /^[a-z_]{1,60}$/.test(identity.reason))return identity.reason;
  return identity?.kind==='possible'?'possible_identity':'source_identity_insufficient';
}
