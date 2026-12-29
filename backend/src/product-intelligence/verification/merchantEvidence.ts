import { manufacturerStore } from '../search/manufacturers';
import { generationComparison } from './modelGeneration';
import {merchantCapability} from '../search/merchantCapabilities';
import { canonicalizeProductUrl } from '../../pipeline/urlCanonicalization';
import { normalizeMerchantUrl, isQualifyingMerchantSeedUrl } from '../search/directUrlIdentity';
import type { SearchCandidate } from '../domain/types';
import { sameBarcode, assessProductIdentityCompatibility, isIdentityFillerToken, merchantAttributeFacts, type ProductIdentityCandidate, type ProductIdentityExpectation } from '../search/productIdentityCompatibility';
import { normalizeProductIdentityTokens } from '../normalizer/ProductIdentityCanonicalizer';
import { classifyCandidatePage } from '../search/CandidatePageClassifier';
import { classifyPdp } from '../search/PdpClassifier';
import { isPubliclyRoutableHost } from '../../user-import/domain/hostSafety';
import {countryAvailability} from '../../shopping/countrySuitability';
import { compareAttributes, quantity } from '../../product-observation/contract';
import { merchantComparison } from './merchantIdentity';

export const MERCHANT_EVIDENCE_VERSION = 'merchant-evidence-v1';
export type MerchantEvidenceState = 'PAGE_VERIFIED' | 'DISCOVERY_VERIFIED' | 'UNRESOLVED' | 'REJECTED';
export type MerchantEvidenceInput = {
  countryAvailability?: import('../../shopping/countrySuitability').CountryAvailability;
  url: string;
  discovery?: { title: string; snippet?: string | null; provider: string };
  page?: ProductIdentityCandidate;
  editorialScorePage?: boolean;
  purchaseSignal?: boolean;
  pageRead: 'READ' | 'UNAVAILABLE' | 'NOT_ATTEMPTED';
};
/** A remote visual hypothesis needs independent, structured facts on the same merchant page. */
export function pageConfirmsVisualIdentity(expected:Pick<ProductIdentityExpectation,'brand'|'model'>, evidence:MerchantEvidenceInput) {
  const same=(a?:string|null,b?:string|null)=>!!a?.trim() && a.trim().toLowerCase()===b?.trim().toLowerCase();
  return evidence.pageRead==='READ' && same(expected.brand,evidence.page?.brand) && same(expected.model,evidence.page?.model);
}
export type OfferVariant = { status: 'matching' | 'unconfirmed' | 'alternative'; label: string };
export type MerchantEvidence = MerchantEvidenceInput & {
  variant?: OfferVariant;
  version: typeof MERCHANT_EVIDENCE_VERSION;
  state: MerchantEvidenceState;
  usable: boolean;
  reason: string;
  origin: 'merchant_page' | 'independent_discovery' | null;
};
const words = (s: string | null | undefined): string[] => normalizeProductIdentityTokens(s ?? '').map(t => t.toLowerCase());

function productName(expected: ProductIdentityExpectation): string | null | undefined {
  if (!expected.name || !expected.offerAttributes?.length) return expected.name;
  // Preserve colour in the identity gate, where an explicit conflict must win.
  const amount = /\b\d+(?:\.\d+)?\s*(?:kg|mg|ml|g|l)\b/gi;
  const length = /\b\d+(?:\.\d+)?\s*(?:mm|cm|m|inches|inch|in)\b/gi;
  const size = expected.offerAttributes.find(attribute => attribute.attribute === 'size');
  const name = expected.offerAttributes.some(attribute => quantity(attribute.value))
    ? expected.name.replace(amount, ' ') : expected.name;
  return (size ? name.replace(length, value =>
    compareAttributes([size], [{ ...size, value }]) === 'supported' ? ' ' : value) : name).trim();
}

function substantiveNameWords(expected: ProductIdentityExpectation): string[] {
  const qualifiers = new Set(words([expected.brand, ...expected.offerAttributes?.map(a => a.value) ?? []].join(' ')));
  return words(productName(expected)).filter(word => !qualifiers.has(word) && !['and', 'with', 'the'].includes(word));
}

function offerVariant(expected: ProductIdentityExpectation, facts: ProductIdentityCandidate, independent: boolean): OfferVariant | undefined {
  if (expected.visualMerchantPolicy === 2 && expected.visualLookupOnly)
    return {status:'unconfirmed', label:'Possible match · Check model and colour'};
  const attributes = [...(expected.offerAttributes ?? [])];
  if (expected.visualMerchantPolicy === 2 && expected.observedColour && !attributes.some(a => a.attribute === 'colour'))
    attributes.push(expected.observedColour);
  if (!attributes.length) return undefined;
  const actual = merchantAttributeFacts(attributes, facts);
  if (expected.visualMerchantPolicy === 2 && expected.observedColour && !actual.some(a=>a.attribute==='colour')) {
    const shade = facts.title?.match(/\b(graphite|midnight|starlight|charcoal|obsidian)\b/i)?.[0];
    if (shade) actual.push({...expected.observedColour, value:shade});
  }
  const labels: string[] = [];
  let status: OfferVariant['status'] = 'matching';
  for (const attribute of attributes) {
    const kind = attribute.attribute === 'colour' ? 'colour' : attribute.attribute === 'pack_count' ? 'pack' : 'size';
    const matches = actual.filter(a => a.attribute === attribute.attribute);
    const match = matches.find(a => compareAttributes([attribute], [a]) === 'supported');
    if (!independent || !matches.length || matches.length > 1) {
      status = 'unconfirmed';
      labels.push(`Check ${kind} at store`);
    } else if (!match) {
      if (status === 'matching') status = 'alternative';
      labels.push(`Another ${kind} · ${matches[0]!.value}`);
    } else {
      labels.push(match.value);
    }
  }
  return { status, label: [...new Set(labels)].join(' · ') };
}

// Display only. Call after qualification against the full identity, never a family fallback.
export function verifiedExactMerchant(evidence?: MerchantEvidence): boolean {
  return evidence?.usable === true && evidence.state === 'PAGE_VERIFIED' && evidence.pageRead === 'READ'
    && (!evidence.variant || evidence.variant.status === 'matching');
}

export function offerVariantRank(variant?: OfferVariant): number {
  return variant?.status === 'alternative' ? 2 : variant?.status === 'unconfirmed' ? 1 : 0;
}

/** Merchant-only gate. The image/enrichment identity policy deliberately remains unchanged. */
export function assessMerchantIdentity(expected: ProductIdentityExpectation, candidate: ProductIdentityCandidate) {
  const generation = generationComparison(expected, candidate);
  if (generation.conflict) return { ok: false, reason: 'model_conflict' as const };
  const comparison = merchantComparison(generation.expected, generation.candidate);
  ({ expected, candidate } = comparison);
  if (comparison.officialSkuValue && expected.model && /^(?:\d{6}|A\d{8})$/i.test(expected.model)
    && comparison.officialSkuValue.toLowerCase() !== expected.model.toLowerCase()) return { ok: false, reason: 'model_conflict' as const };
  expected = { ...expected, name: productName(expected) };
  const separated = expected.offerAttributes !== undefined;
  const base = assessProductIdentityCompatibility(separated ? { ...expected, attributes: undefined } : expected, candidate);
  if (!base.ok) {
    if (base.reason === 'identifier_mismatch' && ['gtin', 'mpn'].some(key => {
      const field = key as 'gtin' | 'mpn';
      return expected[field] && !candidate[field];
    })) return { ok: false, reason: 'identifier_missing' as const };
    return base;
  }
  if (separated && expected.attributes?.length) {
    const facts = merchantAttributeFacts(expected.attributes, candidate);
    if (compareAttributes(expected.attributes, facts) === 'conflict') return { ok: false, reason: 'variant_conflict' as const };
    // Exact brand/model establishes identity even if a merchant omits details.
    // Without a model, keep the defining attributes and require the full name.
    const required = expected.attributes.filter(a => a.attribute !== 'product_form');
    if (!(expected.brand && expected.model) && compareAttributes(required, facts) === 'missing') {
      return { ok: false, reason: 'variant_missing' as const };
    }
  }
  const colour = expected.offerAttributes?.filter(a => a.attribute === 'colour') ?? [];
  if (compareAttributes(colour, merchantAttributeFacts(colour, candidate)) === 'conflict'
    || compareAttributes(colour, merchantAttributeFacts(colour, { title: candidate.title })) === 'conflict') {
    return { ok: false, reason: 'color_conflict' as const };
  }
  if (expected.offerAttributes && !expected.model) {
    const required = substantiveNameWords(expected);
    const actual = new Set(words(candidate.title));
    const onlyGarmentType = colour.length && !required.some(word => !isIdentityFillerToken(word));
    if (onlyGarmentType || !required.length || !required.every(word => actual.has(word))) {
      return { ok: false, reason: 'product_name_missing' as const };
    }
  }
  const requested = words([expected.name, expected.model].filter(Boolean).join(' '));
  let pathName = '';
  try { pathName = candidate.merchantUrl ? new URL(candidate.merchantUrl).pathname : ''; } catch { /* Not identity evidence. */ }
  const title = words([candidate.title, candidate.model].filter(Boolean).join(' '));
  const titleOnly = words(candidate.title);
  for (let i = 1; i < requested.length; i++) {
    if (!/^\d+$/.test(requested[i]!)) continue;
    for (let j = 0; j < titleOnly.length - 1; j++) {
      if (titleOnly[j] === requested[i - 1] && /^\d+$/.test(titleOnly[j + 1]!) && titleOnly[j + 1] !== requested[i]) return { ok: false, reason: 'model_conflict' as const };
    }
  }
  const requestedNumbers = requested.filter(t => /^\d+$/.test(t));
  const actualNumbers = title.filter(t => /^\d+$/.test(t));
  if (requestedNumbers.length && actualNumbers.length && !requestedNumbers.every(t => actualNumbers.includes(t))) return { ok: false, reason: 'model_conflict' as const };
  const actual = new Set([...title, ...words(pathName)]);
  // Pure generation tokens were previously discarded (Tune Beam 2 -> Tune Beam).
  const missingNumber = requested.filter(t => /^\d+$/.test(t)).some(t => !actual.has(t));
  if (missingNumber) {
    const title = words([candidate.title, candidate.model].filter(Boolean).join(' '));
    const titleNumbers = title.filter(t => /^\d+$/.test(t));
    const requiredNumbers = requested.filter(t => /^\d+$/.test(t));
    const otherGeneration = titleNumbers.length > 0 && !requiredNumbers.every(t => titleNumbers.includes(t));
    const path = words(pathName.replace(/\.html?$/i, ''));
    const family = requested.filter(t => !/^\d+$/.test(t) && !words(expected.brand).includes(t));
    const originalGenerationPath = family.length > 1 && path.length === family.length && family.every(t => path.includes(t));
    return { ok: false, reason: otherGeneration || originalGenerationPath ? 'model_conflict' as const : 'model_missing' as const };
  }
  for (const token of requested.filter(t => /^\d+(?:gb|tb)$/.test(t))) {
    if (!actual.has(token)) return { ok: false, reason: title.some(t => /^\d+(?:gb|tb)$/.test(t)) ? 'model_conflict' as const : 'model_missing' as const };
  }
  return base;
}

function safeDestination(raw: string): boolean {
  try {
    const url = new URL(raw);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password
      && (!url.port || url.port === '443' || url.port === '80') && isPubliclyRoutableHost(url.hostname)
      && !url.searchParams.has('url') && !url.searchParams.has('redirect');
  } catch { return false; }
}

export function visualNonProduct(raw: string) {
  try {
    const u = new URL(raw);
    return /^(?:help|support|docs|community|blog|manuals?)\./i.test(u.hostname) ||
      /(?:^|[\/_-])(?:support|manuals?|faq|help|reviews?|blog|news|resource-center|troubleshooting|documentation|downloads?)(?:[\/_.-]|$)/i.test(decodeURIComponent(u.pathname));
  } catch { return true; }
}

const fact = (value?: string | null) => (value ?? '').normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}+]+/gu, ' ').trim();

function modelCodeNormalizer(model:string) {
  // Accept spacing only within an alphanumeric model code. Never trim a suffix,
  // collapse adjacent numbers, or infer a code from a merchant SKU.
  const compact = model.replaceAll(' ','');
  const parts = compact.length>=3 && /^([a-z]{1,8})(\d{1,8})([a-z]{0,3})$/.exec(compact);
  const pattern = parts && !/^(?:pro|max|gen|se)$/.test(parts[3])
    ? new RegExp('\\b'+parts[1]+' ?'+parts[2]+(parts[3]?' ?'+parts[3]:'')+'\\b','g') : null;
  return (s:string) => pattern ? s.replace(pattern,compact) : s;
}

// Applied after the normal PDP, identity, generation and contradiction gates.
// A title can supply a missing marketing model, never override a different one.
function visualRejection(expected: ProductIdentityExpectation, input: MerchantEvidenceInput) {
  const page = input.page;
  if (input.pageRead !== 'READ' || !page) return input.pageRead === 'UNAVAILABLE' ? 'page_unavailable' : 'independent_merchant_page_required';
  const brand = fact(expected.brand), model = fact(expected.model);
  const compact = model.replaceAll(' ','');
  const normalizeCode = modelCodeNormalizer(model);
  const title = normalizeCode(fact(page.title));
  const url = new URL(input.url);
  const store = manufacturerStore(url, brand);
  const phrase = (v: string) => !!v && (' ' + title + ' ').includes(' ' + v + ' ');
  if (/\b(?:compatible with|replacement|accessor(?:y|ies)|ear ?pads?|ear cushions?|carrying case|protective case|covers? for|charger for|cables? for|stands? for|skins? for|renewed|refurbished|pre owned|vs|versus)\b/.test(title)) return 'accessory_or_alternative';
  if (page.brand && brand && fact(page.brand) !== brand) return 'brand_conflict';
  const declared = normalizeCode(fact(page.model));
  if (page.model && model && declared !== normalizeCode(model) && declared !== brand+' '+normalizeCode(model)) return 'model_conflict';
  const codeMatch = /[a-z]/.test(compact) && /\d/.test(compact) && compact.length >= 3 && title.split(' ').includes(compact);
  const suffix = (' ' + title + ' ').split(' ' + (codeMatch ? compact : model) + ' ')[1];
  if (model && suffix && /^(?:pro|max|plus|mini|ultra|lite|gen(?:eration)?|\d{1,2}(?:st|nd|rd|th)?)\b/.test(suffix)) return 'model_conflict';
  if (sameBarcode(expected.gtin,page.gtin)) return null;
  if (!brand || !(fact(page.brand) === brand || phrase(brand) || store)) return 'missing_page_brand';
  if (expected.mpn && page.mpn && fact(expected.mpn) && fact(expected.mpn) === fact(page.mpn)) return null;
  if (!model) return 'missing_expected_model';
  if (page.model) return null;
  const distinctive = model.length >= 4 && (/\d/.test(model) || model.split(' ').length >= 2 &&
    model.split(' ').some(t => !isIdentityFillerToken(t) && t.length >= 3));
  if (!codeMatch && (!distinctive || !phrase(model))) return 'missing_page_model';
  if (!input.purchaseSignal && !store && !merchantCapability(input.url) &&
      !/\/(?:dp|gp\/product|products?)\/[^/]+/i.test(url.pathname)) return 'missing_purchase_evidence';
  return null;
}

export function qualifyMerchantEvidence(expected: ProductIdentityExpectation, input: MerchantEvidenceInput): MerchantEvidence {
  const result = (state: MerchantEvidenceState, reason: string, origin: MerchantEvidence['origin'] = null, variant?: OfferVariant): MerchantEvidence => ({
    ...input, ...(variant ? { variant } : {}), version: MERCHANT_EVIDENCE_VERSION, state, reason, origin,
    usable: state === 'PAGE_VERIFIED' || state === 'DISCOVERY_VERIFIED',
  });
  if (expected.visualMerchantPolicy === 2 && visualNonProduct(input.url)) return result('REJECTED', 'not_product_destination');
  if (input.editorialScorePage) return result('REJECTED', 'not_product_destination');
  if (!safeDestination(input.url)) return result('REJECTED', 'unsafe_destination');
  const url = new URL(input.url);
  if (/\/stores\/[^/]+\/page(?:\/|$)/i.test(url.pathname)
    || /\/(?:s|search|search-results|category|categories|collections)(?:\/|$)/i.test(url.pathname)
    || ['k', 'q', 'search', 'query'].some(key => url.searchParams.has(key))) return result('REJECTED', 'not_product_destination');
  const pdp = classifyPdp({ url: input.url, title: input.discovery?.title, expectedBrand: expected.brand });
  const pageType = classifyCandidatePage({ url: input.url, expectedBrand: expected.brand });
  if (pdp.hardNegative || pdp.verdict === 'not_pdp'
    || ['SOCIAL', 'VIDEO', 'FORUM', 'REVIEW', 'NEWS', 'WIKI', 'SPECIFICATION'].includes(pageType.sourceType)) return result('REJECTED', 'not_product_destination');
  const assess = (facts: ProductIdentityCandidate) => assessMerchantIdentity(expected, { ...facts, merchantUrl: input.url });
  let pageFacts = input.page;
  if (expected.visualMerchantPolicy === 2 && pageFacts?.model && expected.model) {
    const normalize = modelCodeNormalizer(fact(expected.model));
    if (normalize(fact(pageFacts.model)) === normalize(fact(expected.model)) &&
        fact(pageFacts.model) !== fact(expected.model)) {
      pageFacts = {...pageFacts,model:expected.model,title:normalize(fact(pageFacts.title))};
    }
  }
  const page = pageFacts && assessMerchantIdentity(expected, { ...pageFacts, merchantUrl: null });
  const discovery = input.discovery && assess({ title: input.discovery.title });
  const pageRoute = pageFacts && assess(pageFacts);
  // Explicit contradictions always win over another source's positive evidence.
  for (const identity of [page, pageRoute, discovery]) {
    if (identity && !identity.ok && /conflict|identifier_mismatch/.test(identity.reason ?? '')) return result('REJECTED', identity.reason!);
  }
  if (input.pageRead === 'READ' && input.page?.title && page?.ok) return result('PAGE_VERIFIED', 'page_identity_supported', 'merchant_page', offerVariant(expected, input.page, true));
  // Discovery needs a meaningful full-name match, not merely a brand/host or shortlist score.
  const normalized = generationComparison(expected, { title: input.discovery?.title });
  expected = normalized.expected;
  const brand = new Set(words(expected.brand));
  const identityWords = expected.offerAttributes ? [...substantiveNameWords(expected), ...words(expected.model)]
    : words([expected.name, expected.model].filter(Boolean).join(' ')).filter(t => !brand.has(t));
  const titleWords = new Set(words(normalized.candidate.title));
  const comparison = merchantComparison(expected, { title: input.discovery?.title, merchantUrl: input.url });
  // A recognized manufacturer's exact SKU route plus matching product-family
  // words is independent discovery evidence, never a fetched-page claim.
  const family = identityWords.filter(t => !/\d/.test(t) && !['s', 'fit'].includes(t));
  const skuTitle = comparison.officialSku && family.length >= 2 && family.every(t => titleWords.has(t));
  const exactTitle = skuTitle || (identityWords.length > 0 && identityWords.every(t => titleWords.has(t)));
  const recognized = !!merchantCapability(input.url) || pageType.sourceType === 'MARKETPLACE' || (() => {
    const b = words(comparison.expected.brand).join('');
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();
    return b.length >= 2 && ['com', 'in', 'co.in', 'co.uk', 'de', 'fr', 'ca', 'com.au', 'co.jp'].some(suffix => host === `${b}.${suffix}` || host.endsWith(`.${b}.${suffix}`));
  })();
  if (input.pageRead !== 'READ' && input.discovery && discovery?.ok && exactTitle && recognized && isQualifyingMerchantSeedUrl(input.url)) return result('DISCOVERY_VERIFIED', 'independent_discovery_identity_supported', 'independent_discovery', offerVariant(expected, { title: input.discovery.title }, false));
  return result('UNRESOLVED', page && !page.ok ? page.reason! : discovery && !discovery.ok ? discovery.reason! : 'insufficient_independent_evidence');
}

/** Legacy/internal providers must supply independent page facts explicitly. */
export function candidateEvidence(candidate: SearchCandidate): MerchantEvidenceInput {
  const page = candidate.enrichmentMeta?.merchantPageIdentity as ProductIdentityCandidate | undefined;
  return { url: candidate.merchantUrl, countryAvailability:countryAvailability(candidate.enrichmentMeta?.countryAvailability), page, pageRead: page ? 'READ' : 'NOT_ATTEMPTED' };
}

/** No image, description, or metadata capability can leak from discovery into the catalogue merge. */
export function merchantOfferCandidate(evidence: MerchantEvidence, source?: SearchCandidate, expectedBrand?: string | null): SearchCandidate {
  const facts = evidence.origin === 'merchant_page' ? evidence.page : evidence.discovery;
  const pdp = classifyPdp({ url: evidence.url, title: facts?.title, expectedBrand });
  const classification = classifyCandidatePage({ url: evidence.url, sourceTier: source?.sourceTier, title: facts?.title, expectedBrand });
  const commerceVerified = evidence.state === 'PAGE_VERIFIED' && evidence.variant?.status !== 'unconfirmed';
  return { merchantUrl: evidence.url, merchant: source?.merchant ?? new URL(evidence.url).hostname,
    title: facts?.title ?? '', brand: evidence.page?.brand, model: evidence.page?.model,
    image: null, score: 0, pdpScore: evidence.state === 'PAGE_VERIFIED' ? Math.min(1, Math.max(0, source?.pdpScore ?? pdp.score)) : pdp.score, pdpVerdict: 'pdp', sourceType: classification.sourceType,
    sourceTier: source?.sourceTier, pageType: 'PRODUCT', capabilities: { ...classification.capabilities, commerce: true, images: false, metadata: false },
    price: commerceVerified ? source?.price : null,
    currency: commerceVerified ? source?.currency : null,
    enrichmentMeta: { merchantEvidence: evidence, countryAvailability: evidence.countryAvailability,
      ...(commerceVerified ? { availability: source?.enrichmentMeta?.availability } : {}) } };
}

/** A duplicate search hit cannot override contradictory or incomplete fetched page evidence. */
export function qualifyMerchantEvidenceSet(expected: ProductIdentityExpectation, inputs: MerchantEvidenceInput[], options?: { requirePage?: boolean }): MerchantEvidence[] {
  const groups = new Map<string, MerchantEvidence[]>();
  for (const input of inputs) {
    const key = normalizeMerchantUrl(canonicalizeProductUrl(input.url)) ?? input.url;
    const group = groups.get(key) ?? [];
    let qualified = qualifyMerchantEvidence(expected, input);
    if (expected.visualMerchantPolicy === 2 && qualified.state !== 'REJECTED') {
      const reason = visualRejection(expected, input);
      if (reason || qualified.state !== 'PAGE_VERIFIED') {
        const rejected = reason && /conflict|alternative/.test(reason);
        qualified = { ...qualified, usable: false, origin: null, state: rejected ? 'REJECTED' : 'UNRESOLVED',
          reason: reason ?? 'page_identity_unconfirmed' };
      }
    }
    group.push(options?.requirePage && qualified.state === 'DISCOVERY_VERIFIED' ? { ...qualified, state: 'UNRESOLVED', usable: false, origin: null, reason: 'independent_merchant_page_required' } : qualified);
    groups.set(key, group);
  }
  return [...groups.values()].map(group => group.find(e => e.state === 'REJECTED')
    ?? group.find(e => e.state === 'PAGE_VERIFIED')
    ?? group.find(e => e.pageRead === 'READ')
    ?? group.find(e => e.state === 'DISCOVERY_VERIFIED') ?? group[0]!);
}
