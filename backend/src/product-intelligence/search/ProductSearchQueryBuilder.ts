import { videoConsumer } from '../budget';
import {identityAttributes, observationFromEvidence, observationTerms, offerAttributes} from '../../product-observation/contract';
import type { AiDraftInput, NormalizedProduct } from '../domain/types';
import { normalizeProductIdentityTokens } from '../normalizer/ProductIdentityCanonicalizer';
import { normalizeQueryTokens } from './QueryNormalizer';

export type ProductSearchQuery = {
  query: string;
  terms: string[];
  reasons: string[];
};

function addTokens(target: string[], value: string | null | undefined): void {
  for (const token of normalizeQueryTokens(value)) {
    if (!target.some((existing) => existing.toLowerCase() === token.toLowerCase())) {
      target.push(token);
    }
  }
}

function addIdentityTokens(
  target: string[],
  value: string | null | undefined,
): void {
  for (const token of normalizeProductIdentityTokens(value)) {
    if (!target.some((existing) => existing.toLowerCase() === token.toLowerCase())) {
      target.push(token);
    }
  }
}

/** Builds a compact, deterministic product query from persisted extraction context. */
export function buildProductSearchQuery(
  draft: AiDraftInput,
  product: NormalizedProduct,
  options?: { merchantOnly?: boolean; identityFirst?: boolean },
): ProductSearchQuery {
  const observation = observationFromEvidence(draft.evidence);
  const hint = draft.evidence?.discoveryProductType;
  const listType = options?.identityFirst && typeof hint==='string' && /^[a-z]{3,18}$/.test(hint) ? hint : '';
  const code = draft.evidence?.videoIdentityEvidence === 'gemini_visual' && typeof draft.evidence.discoveryStyleCode === 'string'
    ? draft.evidence.discoveryStyleCode : '';
  // Query hints are never copied into the identity expectation or verification inputs.
  const spoken = draft.evidence?.videoIdentityEvidence === 'gemini_visual' && typeof draft.evidence.discoverySpokenName === 'string'
    ? draft.evidence.discoverySpokenName : '';
  // Keep the exact part number intact. Tokenizing EFR-526 as two words
  // increases family matches at the expense of the target model.
  const part = draft.model?.trim();
  if(options?.identityFirst && videoConsumer() && part && product.brand &&
     !code && !spoken && /^(?=.*[a-z])(?=.*\d)[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(part) &&
     part.length<=48 && !observation?.identifiers.length && !identityAttributes(draft.evidence).length){
    const terms=[product.brand,part];
    addIdentityTokens(terms,listType || observation?.productType);
    return {query:terms.join(' '),terms,reasons:['merchant_model_code']};
  }
  if (options?.identityFirst && observation) {
    const terms: string[] = code ? [code] : [];
    addIdentityTokens(terms, spoken);
    const title = normalizeProductIdentityTokens(product.name);
    for (const attribute of offerAttributes(draft.evidence, product.category)) {
      const variant = normalizeProductIdentityTokens(attribute.value).map(token => token.toLowerCase());
      if (!variant.length) continue;
      for (let index = title.length - variant.length; index >= 0; index--) {
        if (variant.every((token, offset) => token === title[index + offset]?.toLowerCase())) {
          title.splice(index, variant.length);
        }
      }
    }
    for (const value of [
      ...observation.identifiers.filter(id => id.scheme !== 'sku').map(id => id.value),
      product.brand,
      product.model,
      observation.productLine,
      title.join(' '),
      observation.productType,
      ...identityAttributes(draft.evidence).map(attribute => attribute.value),
    ]) addIdentityTokens(terms, value);
    // Keep the same model cache key whether or not this clip has a legible
    // mark. Colour is a listing qualifier, never evidence of a generation.
    if (draft.evidence?.videoIdentityEvidence === 'gemini_visual' && !draft.model &&
        !(draft.evidence.visualMerchantPolicy === 2 && draft.evidence.visualLookupOnly)) {
      for (const fact of observation.attributes) {
        if (fact.origin === 'observed' && ['colour','material'].includes(fact.attribute)) addIdentityTokens(terms,fact.value);
      }
    }
    addIdentityTokens(terms,listType);
    const bounded = terms.slice(0, 24);
    return { query: bounded.join(' '), terms: bounded, reasons: ['product_identity'] };
  }

  const terms: string[] = [];
  const reasons: string[] = [];
  addIdentityTokens(terms, product.brand);
  if (product.brand) reasons.push('brand');

  addIdentityTokens(terms, product.name);
  reasons.push('name');

  if (product.model) {
    addIdentityTokens(terms, product.model);
    reasons.push('model');
  }

  addIdentityTokens(terms,listType);
  const logos = Array.isArray(draft.evidence?.logoHits)
    ? draft.evidence.logoHits.filter((v): v is string => typeof v === 'string')
    : [];
  for (const logo of logos.slice(0, 2)) addIdentityTokens(terms, logo);
  if (logos.length) reasons.push('logo');

  const summary = typeof draft.evidence?.summary === 'string' ? draft.evidence.summary : null;
  const context = [summary, draft.reasoning, draft.videoTitle]
    .flatMap((value) => normalizeQueryTokens(value))
    .filter((token) => /\d/.test(token) || /^[A-Z0-9-]{3,}$/.test(token))
    .slice(0, 2);
  for (const token of context) {
    addTokens(terms, token);
  }
  if (context.length) reasons.push('multimodal_context');

  if (product.category && product.category !== 'unknown' && terms.length < 4) {
    addTokens(terms, product.category);
    reasons.push('category');
  }
  // Image discovery retains its original query. Shopping reserves the complete
  // explicit model before spending the remaining budget on descriptive words.
  const reserved: string[] = options?.merchantOnly && code ? [code] : [];
  if (options?.merchantOnly) {
    addIdentityTokens(reserved, spoken);
    addIdentityTokens(reserved, product.brand);
    addIdentityTokens(reserved, product.model);
  }
  if (observation) {
    addIdentityTokens(reserved, product.brand);
    addIdentityTokens(reserved, product.model);
    addIdentityTokens(reserved, product.name);
    addIdentityTokens(reserved, observation.productType);
  }
  const attributes = observationTerms(draft.evidence);
  for (const value of attributes) addIdentityTokens(reserved, value);
  const bounded = attributes.length || options?.merchantOnly
    ? [...reserved, ...terms.filter(t => !reserved.some(r => r.toLowerCase() === t.toLowerCase()))]
      .slice(0, Math.min(24, Math.max(10, reserved.length)))
    : terms.slice(0, 6);
  return { query: bounded.join(' '), terms: bounded, reasons };
}
