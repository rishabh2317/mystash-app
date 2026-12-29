import {shoppingOfferId} from '../shopping/storedDestinations';
import { createHash } from 'node:crypto';
import type { ResolveDraftResult } from '../product-intelligence/domain/types';
import { merchantUrlsMatch } from '../product-intelligence/search/directUrlIdentity';
import type { ProductIdentityExpectation } from '../product-intelligence/search/productIdentityCompatibility';
import { pageConfirmsVisualIdentity, type MerchantEvidenceInput } from '../product-intelligence/verification/merchantEvidence';
import type { ProductObservation } from './contract';
import { qualifiedListings } from './listings';

export const FIND_OFFER_POLICY = 1;
const OFFER_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
type Listing = ReturnType<typeof qualifiedListings>[number];
export type MerchantAction = Listing & { id: string; offerId:string; expiresAt: string };
export type FindOfferDecision = {
  country: string;
  policy: number;
  expectation: ProductIdentityExpectation;
  status: 'ready' | 'pending' | 'exhausted';
  reason: string;
  actions: MerchantAction[];
};

export function decideFindOffers(
  productId: string,
  country: string,
  expectation: ProductIdentityExpectation,
  result: ResolveDraftResult | undefined,
  observation: Pick<ProductObservation, 'visibleName' | 'productLine'> | null,
  grounding?: unknown,
  now = Date.now(),
): FindOfferDecision {
  const raw = result?.merchantEvidence ?? result?.discovered?.metadata.merchant_evidence;
  const evidence: MerchantEvidenceInput[] = Array.isArray(raw) ? raw : [];
  const identifierOnly = grounding === 'identifier_only';
  const visual = grounding === 'gemini_visual';
  const corroborated = identifierOnly ? evidence.filter(({pageRead, page}) => {
    if (pageRead !== 'READ' || !page) return false;
    return (['gtin', 'mpn', 'model'] as const).some(key =>
      expectation[key] && page[key] && expectation[key]!.toLowerCase() === page[key]!.toLowerCase());
  }) : evidence;

  // Manufacturer codes can collide across brands. A GTIN identifies the trade item.
  const brands = new Set(corroborated.map(item => item.page?.brand?.trim().toLowerCase()).filter(Boolean));
  const ambiguous = identifierOnly && !expectation.gtin && brands.size > 1;
  const listings = ambiguous ? [] : qualifiedListings(expectation, corroborated, {
    country, observedName: observation?.visibleName, observedLine: observation?.productLine,
    includeVerifiedPages: true, requireExactPackage: grounding === 'package_label_lookup',
  });
  const actions = listings.filter(listing => !visual || expectation.visualMerchantPolicy === 2 || (listing.evidence.state === 'PAGE_VERIFIED' && pageConfirmsVisualIdentity(expectation,listing.evidence))).map(listing => {
    const exactCatalogOffer = result?.catalogProductId && merchantUrlsMatch(result.merchantUrl, listing.url)
      && listing.evidence.state === 'PAGE_VERIFIED' && !listing.evidence.variant;
    const key = JSON.stringify([FIND_OFFER_POLICY, productId, country, listing.url]);
    return {
      ...listing,
      offerId: shoppingOfferId(listing.url),
      id: createHash('sha256').update(key).digest('hex'),
      label: exactCatalogOffer ? 'Buy' : listing.label,
      qualification: listing.evidence.variant?.label ?? listing.qualification,
      expiresAt: new Date(now + OFFER_LIFETIME_MS).toISOString(),
    };
  });

  const decision = { policy: FIND_OFFER_POLICY, country, expectation, actions };
  if (actions.length) return { ...decision, status: 'ready',
    reason: visual && expectation.visualLookupOnly ? 'unconfirmed_visual_listing' : 'qualified' };
  if (ambiguous) return { ...decision, status: 'exhausted', reason: 'identifier_collision' };
  const transientSearch = result?.decision === 'unresolved_search_failed' && /^(network|timeout|quota):/.test(result.reason);
  const transientPage = evidence.some(e => e.pageRead === 'UNAVAILABLE' && !('state' in e && e.state === 'REJECTED'));
  if (transientSearch || transientPage) return { ...decision, status: 'pending', reason: 'provider_unavailable' };
  if (visual && expectation.visualMerchantPolicy === 2) {
    const failed = evidence.find(item => item.pageRead === 'READ' && 'usable' in item && !item.usable);
    if (failed && 'reason' in failed && typeof failed.reason === 'string')
      return { ...decision, status: 'exhausted', reason: failed.reason };
  }
  const rejection = evidence.find(e => 'state' in e && e.state === 'REJECTED');
  const reason = rejection && 'reason' in rejection && typeof rejection.reason === 'string' ? rejection.reason : result?.decision;
  return { ...decision, status: 'exhausted', reason: reason ?? 'no_candidate' };
}
