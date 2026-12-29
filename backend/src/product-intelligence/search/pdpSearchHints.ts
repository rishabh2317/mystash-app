import { manufacturerHint } from './manufacturers';
import {
  identityAttributes,
  offerAttributes,
  observationFromEvidence,
} from '../../product-observation/contract';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AiDraftInput } from '../domain/types';
import { ProductNormalizer } from '../normalizer/ProductNormalizer';
import type { PdpRankHints } from './PdpRanker';

/** Per-draft identity hints for PDP ranking and enrichment. */
export const pdpSearchHintsAls = new AsyncLocalStorage<PdpRankHints>();

export function getPdpSearchHints(): PdpRankHints {
  return pdpSearchHintsAls.getStore() ?? {};
}

function filled(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Search, shortlist, and enrichment must see the caller’s expectation.
 * A raw query fills the name only when the expectation is empty. It never
 * replaces a brand, name, model, or category that was already set.
 */
export function identityExpectationForSearch(
  expectation: PdpRankHints | null | undefined,
  query?: string | null,
): PdpRankHints {
  const brand = filled(expectation?.brand);
  const name = filled(expectation?.name);
  const model = filled(expectation?.model);
  const category = filled(expectation?.category);
  const populated = Boolean(brand || name || model || category);
  return {
    ...(expectation?.visualMerchantPolicy === 2 && {
      visualMerchantPolicy: 2 as const,
      visualLookupOnly: expectation.visualLookupOnly,
      observedColour: expectation.observedColour,
    }),
    ...(expectation?.commerceCountry ? { commerceCountry: expectation.commerceCountry } : {}),
    ...(expectation?.attributes?.length ? { attributes: expectation.attributes } : {}),
    ...(expectation?.offerAttributes ? { offerAttributes: expectation.offerAttributes } : {}),
    ...(filled(expectation?.variantContext) ? { variantContext: filled(expectation?.variantContext) } : {}),
    ...(filled(expectation?.gtin) ? { gtin: filled(expectation?.gtin) } : {}),
    ...(filled(expectation?.mpn) ? { mpn: filled(expectation?.mpn) } : {}),
    brand,
    name: name ?? (populated ? null : filled(query)),
    model,
    category,
  };
}

const userIdentityNormalizer = new ProductNormalizer();

/**
 * The only identity expectation used for a User-import draft.
 * Shortlist, enrichment, and post-enrichment validation must see this object,
 * not an empty store and not the raw search query.
 */
export function userIdentityExpectation(draft: AiDraftInput): PdpRankHints {
  const norm = userIdentityNormalizer.normalize(draft);
  const visual =
    draft.evidence?.videoIdentityEvidence === 'gemini_visual' && draft.evidence.visualMerchantPolicy === 2;
  const lookup =
    visual &&
    draft.evidence?.visualLookupOnly === true &&
    !draft.model &&
    typeof draft.evidence.discoverySpokenName === 'string' &&
    manufacturerHint(draft.evidence.discoverySpokenName)
      ? draft.evidence.discoverySpokenName
      : null;
  const hint =
    visual && draft.model && typeof draft.evidence?.visualBrandHint === 'string'
      ? draft.evidence.visualBrandHint
      : null;
  const brand = draft.brand || hint || (visual ? manufacturerHint(draft.model || lookup) : null);
  const compact = (value: string) => value.toLowerCase().replace(/[^\p{L}\d]+/gu, '');
  const canonical =
    visual && brand && draft.model && compact(brand + draft.model) === compact(draft.name)
      ? brand + ' ' + draft.model
      : norm.name;
  return {
    ...(visual && {
      visualMerchantPolicy: 2 as const,
      visualLookupOnly: !!lookup,
      observedColour: observationFromEvidence(draft.evidence)?.attributes.find(
        (a) => a.attribute === 'colour' && a.origin === 'observed',
      ),
    }),
    commerceCountry: draft.commerceCountry,
    attributes: identityAttributes(draft.evidence),
    offerAttributes: observationFromEvidence(draft.evidence)
      ? offerAttributes(draft.evidence, norm.category)
      : undefined,
    variantContext: draft.videoTitle ?? null,
    gtin:
      observationFromEvidence(draft.evidence)?.identifiers.find((i) => i.scheme === 'gtin')?.value ??
      (typeof draft.evidence?.gtin === 'string' ? draft.evidence.gtin : null),
    mpn:
      observationFromEvidence(draft.evidence)?.identifiers.find((i) => i.scheme === 'mpn')?.value ??
      (typeof draft.evidence?.mpn === 'string' ? draft.evidence.mpn : null),
    brand: draft.evidence?.videoIdentityEvidence === 'gemini_visual' ? brand : norm.brand,
    name: canonical,
    model: draft.evidence?.videoIdentityEvidence === 'gemini_visual' ? draft.model || lookup : norm.model,
    category:
      norm.category === 'unknown'
        ? (observationFromEvidence(draft.evidence)?.productType ?? null)
        : norm.category,
  };
}
