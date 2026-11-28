import type { MediaUnderstandingResult, ProductCandidate, ProductEvidence } from '../../domain/types';
import { observationFromEvidence } from '../../product-observation/contract';
import { meaningfulDiscoveryDescription } from '../../shopping/discoveryDestination';
import { isIdentityFillerToken } from '../../product-intelligence/search/productIdentityCompatibility';

function words(value: unknown): string[] {
  return typeof value === 'string'
    ? value.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    : [];
}

/** Classify the photo evidence independently of any merchant search result. */
export function groundImageIdentity(
  product: ProductCandidate,
  facts: MediaUnderstandingResult,
): ProductEvidence['imageIdentityEvidence'] {
  const brandText = product.brand;
  const brand = words(brandText);
  if (!brandText || !brand.length || brandText.length > 80 || /https?:|www\.|[<>@]/i.test(brandText)) return undefined;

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
