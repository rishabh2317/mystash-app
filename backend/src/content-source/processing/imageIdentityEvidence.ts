import type { MediaUnderstandingResult, ProductCandidate, ProductEvidence } from '../../domain/types';
import { observationFromEvidence } from '../../product-observation/contract';
import { meaningfulDiscoveryDescription } from '../../shopping/discoveryDestination';
import { isIdentityFillerToken } from '../../product-intelligence/search/productIdentityCompatibility';

function words(value: unknown): string[] {
  return typeof value === 'string'
    ? value.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    : [];
}

/** Repair an overlong proposed brand only when both independent image channels read
 * the same literal label on a single object. Unrelated OCR from another package
 * must never change the search identity. */
export function corroboratedImageBrand(proposed:string|null|undefined, facts:MediaUnderstandingResult):string|null {
  if (facts.providerMeta?.vision === 'gemini' && facts.providerMeta.ocr === 'gemini') return null;
  const literal=facts.objects.length===1 ? facts.objects[0]?.attributes?.brandText?.trim() : null;
  if(!literal || !proposed || literal.length>80 || /[@<>:/]/.test(literal)) return null;
  const observed=words(literal).join(' ');
  const inferred=words(proposed).join(' ');
  if(observed.length<3 || observed===inferred || !(` ${inferred} `).includes(` ${observed} `)) return null;
  const frame=facts.objects[0]!.frameIndex;
  const inOcr=facts.ocr.some(line=>line.frameIndex===frame && line.text.split(/\r?\n/).some(text=>words(text).join(' ')===observed));
  return inOcr ? literal : null;
}

/** Classify the photo evidence independently of any merchant search result. */
export function groundImageIdentity(
  product: ProductCandidate,
  facts: MediaUnderstandingResult,
): ProductEvidence['imageIdentityEvidence'] {
  if (facts.providerMeta?.vision === 'gemini' && facts.objects.length > 1) {
    const ids = typeof product.evidence === 'object' ? product.evidence.objectIds ?? [] : [];
    const matching = facts.objects.filter(o => o.objectId && ids.includes(o.objectId));
    const owners = new Set(matching.length === 1 ? [matching[0].objectId] : []);
    // Global or neighboring inscriptions must not substantiate an exact label in a multi-item photo.
    facts = {...facts, objects: matching, ocr: facts.ocr.filter(line => line.objectId && owners.has(line.objectId))};
  }
  const brandText = product.brand;
  const brand = words(brandText);
  if (!brandText || !brand.length) {
    const identifiers = observationFromEvidence(product.evidence)?.identifiers ?? [];
    const values = [product.model, ...identifiers.filter(id => id.scheme !== 'sku').map(id => id.value)]
      .filter((value): value is string => Boolean(value && /^[a-z0-9-]{4,32}$/i.test(value) && /\d/.test(value)));
    const ocr = facts.ocr.flatMap(entry => entry.text.split(/[^a-z0-9-]+/i)).map(value => value.toLowerCase());
    return values.some(value => ocr.includes(value.toLowerCase())) ? 'identifier_only' : undefined;
  }
  if (brandText.length > 80 || /https?:|www\.|[<>@]/i.test(brandText)) return undefined;

  const observation = observationFromEvidence(product.evidence);
  const model = words(product.model);
  const hasModel = model.join('').length >= 3;
  const common = new Set([...brand, ...words(observation?.productType)]);
  const names = [observation?.productLine, observation?.visibleName, product.name]
    .map(words)
    .filter(name => name.some(word => word.length >= 2 && !common.has(word)));

  const visibleName = observation?.visibleName;
  const visibleWords = words(visibleName);
  const maySearchByName = !!visibleName && !visibleName.includes('@')
    && meaningfulDiscoveryDescription(visibleName, product.brand)
    && visibleWords.some(word => word.length >= 3 && !common.has(word) && !isIdentityFillerToken(word));
  let groundedName = false;
  const lines = facts.ocr.flatMap(entry =>
    entry.text.split(/\r?\n/).filter(line => line.trim()).map(text => ({
      frame: entry.frameIndex, tokens: words(text),
    })),
  );
  for (let start = 0; start < lines.length; start++) {
    const frame = lines[start]?.frame;
    const window: string[] = [];
    // OCR may order neighbouring label fragments differently from the product name.
    for (const line of lines.slice(start, start + 3)) {
      if (line.frame !== frame) break;
      window.push(...line.tokens);
    }
    const tokens = new Set(window);
    const hasPhrase = (phrase: string[]) => window.some((_, index) =>
      phrase.every((word, offset) => word === window[index + offset]),
    );
    if (hasPhrase(brand) && ((hasModel && hasPhrase(model)) || names.some(name => name.every(word => tokens.has(word))))) {
      return 'ocr_label';
    }
    if (maySearchByName && hasPhrase(visibleWords)) groundedName = true;
  }

  const matches = (value: unknown, expected: string[]) => words(value).join(' ') === expected.join(' ');
  if (hasModel && facts.objects.some(object =>
    matches(object.attributes?.brandText, brand) && matches(object.attributes?.visibleIdentifier, model)
  )) return 'visible_identifier';

  if (groundedName) return 'grounded_name';

  if (!product.sources.includes('VISION') || !facts.objects.length
    || !meaningfulDiscoveryDescription(product.name, brandText)
    || product.name.includes('@')) return undefined;
  const typeWords = new Set([...common, ...facts.objects.flatMap(object => words(object.label))]);
  if (!words(product.name).some(word => word.length >= 3 && !typeWords.has(word) && !isIdentityFillerToken(word))) {
    return undefined;
  }
  // Only a literal brand on the sole detected object can corroborate an
  // otherwise visual guess. A brand on a different package must not promote it.
  const object = facts.objects.length === 1 ? facts.objects[0] : undefined;
  if (object && matches(object.attributes?.brandText, brand)) {
    if (object.attributes?.visibleIdentifier && hasModel && !matches(object.attributes.visibleIdentifier, model)) return undefined;
    return 'visual_brand';
  }
  return 'visual_hypothesis';
}
