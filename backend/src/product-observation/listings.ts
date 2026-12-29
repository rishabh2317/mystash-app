import { merchantOfferGroupKey } from '../product-intelligence/search/merchantOfferDedupe';
import type { MerchantEvidence, MerchantEvidenceInput } from '../product-intelligence/verification/merchantEvidence';
import { qualifyMerchantEvidenceSet } from '../product-intelligence/verification/merchantEvidence';
import type { ProductIdentityExpectation } from '../product-intelligence/search/productIdentityCompatibility';
import { normalizeProductIdentityTokens } from '../product-intelligence/normalizer/ProductIdentityCanonicalizer';
import { isIdentityFillerToken } from '../product-intelligence/search/productIdentityCompatibility';
import {countrySuitability} from '../shopping/countrySuitability';
import {offerVariantRank, verifiedExactMerchant} from '../product-intelligence/verification/merchantEvidence';
import { meaningfulDiscoveryDescription } from '../shopping/discoveryDestination';

function confirmsExactPackage(expected: ProductIdentityExpectation, item: MerchantEvidence): boolean {
  if (item.state !== 'PAGE_VERIFIED' || item.pageRead !== 'READ' || item.variant?.status !== 'matching') return false;
  const brandKey = (brand?: string | null) => brand?.trim().toLowerCase().replace(/’/g, "'");
  if (!expected.brand || brandKey(item.page?.brand) !== brandKey(expected.brand)) return false;
  const tokens = (value?: string | null) => normalizeProductIdentityTokens(value).map(token => token.toLowerCase());
  const brandTokens = new Set(tokens(expected.brand));
  const name = tokens(expected.name).filter(token => !brandTokens.has(token));
  const title = new Set(tokens(item.page?.title));
  return name.length > 0 && name.every(token => title.has(token));
}

/** Listing actions never establish a Stash product, price, stock or location availability. */
export function qualifiedListings(
  expected: ProductIdentityExpectation,
  evidence: MerchantEvidenceInput[],
  options?: { includeVerifiedPages?: boolean; requireExactPackage?: boolean; observedName?: string | null; observedLine?: string | null; country?:string },
) {
  const assessed = qualifyMerchantEvidenceSet(expected, evidence);
  const observedName = options?.observedName;
  const tokens = (text: string | null | undefined) => normalizeProductIdentityTokens(text).map(token => token.toLowerCase());
  const nameTokens = new Set(tokens(observedName));
  const lineTokens = tokens(options?.observedLine).filter(token =>
    token.length >= 3 && !nameTokens.has(token) && !isIdentityFillerToken(token));
  const variantTokens = new Set(expected.attributes?.flatMap(attribute => tokens(attribute.value)));
  const omittedTokens = tokens(expected.name).filter(token =>
    !nameTokens.has(token) && !variantTokens.has(token) && !isIdentityFillerToken(token));
  const family = expected.visualMerchantPolicy !== 2 && !options?.requireExactPackage && observedName && expected.brand && meaningfulDiscoveryDescription(observedName, expected.brand)
    ? assessed.flatMap(item => {
        if (item.state !== 'UNRESOLVED') return [];
        const title = new Set(tokens(item.pageRead === 'READ' ? item.page?.title : item.discovery?.title));
        const sharedLine = lineTokens.find(token => title.has(token));
        if (omittedTokens.length && !sharedLine) return [];
        const name = sharedLine ? `${observedName} ${sharedLine}` : observedName;
        return qualifyMerchantEvidenceSet({ ...expected, name, attributes: undefined }, [item])
          .filter(candidate => candidate.usable);
      })
    : [];
  const listings = assessed.filter(item => item.state === 'DISCOVERY_VERIFIED'
    || (options?.includeVerifiedPages && item.state === 'PAGE_VERIFIED'));
  const rank = (item:typeof assessed[number]) => countrySuitability(item.url,options?.country,item.countryAvailability);
  const eligible = options?.requireExactPackage
    ? listings.filter(item => confirmsExactPackage(expected, item))
    : [...listings, ...family];
  const merchants = new Set<string>();
  return eligible.filter(item=>rank(item)<3)
    .sort((a,b)=>offerVariantRank(a.variant)-offerVariantRank(b.variant) || rank(a)-rank(b))
    .filter(item => {
      if (expected.visualMerchantPolicy !== 2) return true;
      const merchant = merchantOfferGroupKey(item.url);
      if (merchants.has(merchant)) return false;
      merchants.add(merchant);
      return true;
    })
    .slice(0, 3).map(item => ({
    url: item.url,
    merchant: new URL(item.url).hostname.replace(/^www\./, ''),
    label: 'View listing',
    verifiedExact: !family.includes(item) && verifiedExactMerchant(item),
    qualification: 'Check variant and delivery at the store',
    evidence: item,
  }));
}
