import type { CatalogProduct } from '../domain/types';
import { productPathParts, type ProductIdentityExpectation } from '../search/productIdentityCompatibility';
import { textSupportsProductLine } from '../specificity/ProductSpecificityScorer';
import { assessMerchantIdentity } from './merchantEvidence';
import { merchantComparison } from './merchantIdentity';

const BUY_URL_CONTRADICTIONS = new Set([
  'brand_conflict',
  'model_conflict',
  'color_conflict',
  'type_conflict',
]);

function pathTitle(url: string): string {
  try {
    return decodeURIComponent(productPathParts(url).join('/')).replace(/[/-]+/g, ' ');
  } catch {
    return '';
  }
}

/** A buy URL may omit the model (an ASIN). It may not name a different product. */
export function buyUrlContradictsExpectation(
  expectation: ProductIdentityExpectation,
  url: string | null | undefined,
): boolean {
  if (!url) return false;
  // This is a URL heuristic, not fetched merchant text. Strip only recognized
  // manufacturer routing before deriving its comparison title, just as the
  // merchant gate does; otherwise E484402-000/00 invents generation conflicts.
  const comparisonUrl = merchantComparison(expectation, { merchantUrl: url }).candidate.merchantUrl ?? url;
  const result = assessMerchantIdentity(expectation, {
    title: pathTitle(comparisonUrl),
    merchantUrl: url,
  });
  return result.reason != null && BUY_URL_CONTRADICTIONS.has(result.reason);
}

// A hit must be attachable before it can suppress discovery. Recheck on binding
// because the underlying catalogue row may have changed during the lookup.
export function catalogMatchesFind(
  product: CatalogProduct | null | undefined,
  expectation: ProductIdentityExpectation,
  lineTokens: string[],
): boolean {
  if (!product || product.verificationStatus !== 'VERIFIED') return false;
  const identityOk = assessMerchantIdentity(expectation, {
    title: product.name,
    brand: product.brand,
    model: product.model,
    merchantUrl: product.merchantUrl,
    category: product.category,
  }).ok;
  if (!identityOk) return false;
  if (
    !textSupportsProductLine(lineTokens, [
      product.name,
      product.brand,
      product.model,
      product.merchantUrl,
    ])
  ) {
    return false;
  }
  return !buyUrlContradictsExpectation(expectation, product.preferredShoppingUrl);
}
