import {canonicalizeProductUrl} from '../pipeline/urlCanonicalization';
import {isAmazonMarketplaceHost} from './productUrlIdentity';
import {storedMerchantIdentity} from './storedMerchantIdentity';
import { MERCHANT_EVIDENCE_VERSION } from '../product-intelligence/verification/merchantEvidence';
import { createHash } from 'node:crypto';
import { parseRegionalUrls } from '../merchant-pricing/MerchantRegionResolver';
import { detectMerchantLabel } from '../product-intelligence/enrichment/merchantDetect';
import { merchantUrlsMatch, normalizeMerchantUrl } from '../product-intelligence/search/directUrlIdentity';
import type { CatalogProduct } from '../product-intelligence/domain/types';
import type { DiscoveredProductRecord } from '../discovered/domain/types';
import { resolveShoppingSelectionForProduct } from './ShoppingConfiguration';
import { classifyShoppingProvider } from './shoppingPriorityConfig';
import { validHttpUrl } from './urlValidation';
import {countrySuitability,countryAvailability,type CountryAvailability,rankCountryOffers} from './countrySuitability';
import {verifiedExactMerchant, offerVariantRank, qualifyMerchantEvidenceSet,type MerchantEvidence,type MerchantEvidenceInput,type OfferVariant} from '../product-intelligence/verification/merchantEvidence';

export type StoredDestinationType = 'configured' | 'affiliate' | 'preferred' | 'merchant';

export type StoredShoppingDestination = {
  /** Display evidence only. Never authorizes a merchant redirect. */
  verifiedExact?: boolean;
  variant?: OfferVariant;
  countryAvailability?: CountryAvailability;
  offerId: string;
  url: string;
  merchant: string | null;
  shoppingProvider: string;
  destinationType: StoredDestinationType;
  price: string | null;
  currency: string | null;
  availability: string | null;
  /** Explicit country → URL map. Never invented from TLD rewriting. */
  regionalUrls: Record<string, string> | null;
};

export type StoredShoppingSource = {
  name?: string;
  model?: string | null;
  merchant: string | null;
  merchantUrl: string | null;
  preferredShoppingUrl: string | null;
  price: string | null;
  currency: string | null;
  brand: string | null;
  metadata: Record<string, unknown> | null | undefined;
  catalogProductId?: string | null;
};

type CandidateHint = {
  countryAvailability?: CountryAvailability;
  url?: string | null;
  merchant?: string | null;
  price?: string | null;
  currency?: string | null;
  availability?: string | null;
  shoppingProvider?: string | null;
  sourceType?: string | null;
  destinationType?: StoredDestinationType;
  regionalUrls?: Record<string, string> | null;
};

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Stable opaque id — clients send this back; they never send a URL. */
export function shoppingOfferId(url: string): string {
  const key = normalizeMerchantUrl(url) ?? url.trim();
  return createHash('sha1').update(key).digest('hex').slice(0, 16);
}

export function catalogShoppingSource(product: CatalogProduct): StoredShoppingSource {
  return {
    name: product.name, model: product.model,
    merchant: product.merchant,
    merchantUrl: product.merchantUrl,
    preferredShoppingUrl: product.preferredShoppingUrl,
    price: product.price,
    currency: product.currency,
    brand: product.brand,
    metadata: product.metadata,
    catalogProductId: product.id,
  };
}

export function discoveredShoppingSource(product: DiscoveredProductRecord): StoredShoppingSource {
  return {
    name: product.name, model: typeof product.metadata.model==='string'?product.metadata.model:null,
    merchant: product.merchant,
    merchantUrl: product.merchantUrl,
    preferredShoppingUrl: null,
    price: product.price,
    currency: product.currency,
    brand: product.brand,
    metadata: product.metadata,
    catalogProductId: null,
  };
}

function readOffer(metadata: Record<string, unknown> | null | undefined): {
  merchant: string | null;
  merchantUrl: string | null;
  price: string | null;
  currency: string | null;
  availability: string | null;
} | null {
  const raw = metadata && typeof metadata === 'object' ? metadata.offer : null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const merchantUrl = text(row.merchantUrl);
  if (!merchantUrl && !text(row.price) && !text(row.merchant)) return null;
  return {
    merchant: text(row.merchant),
    merchantUrl,
    price: text(row.price),
    currency: text(row.currency),
    availability: text(row.availability),
  };
}

function metadataAvailability(metadata: Record<string, unknown> | null | undefined): string | null {
  if (!metadata || typeof metadata !== 'object') return null;
  return text(metadata.availability);
}

function readCandidates(metadata: Record<string, unknown> | null | undefined): CandidateHint[] {
  if (!metadata || typeof metadata !== 'object') return [];
  const raw = metadata.shopping_candidates;
  if (!Array.isArray(raw)) return [];
  const out: CandidateHint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const url = text(row.url);
    if (!url) continue;
    out.push({
      url,
      merchant: text(row.merchant),
      price: text(row.price),
      currency: text(row.currency),
      availability: text(row.availability),
      shoppingProvider: text(row.shoppingProvider),
      sourceType: text(row.sourceType) ?? text(row.sourceTier),
      destinationType: 'merchant',
      regionalUrls:
        parseRegionalUrls(row.regionalUrls) ??
        parseRegionalUrls(row.regional_urls) ??
        parseRegionalUrls(row.urlsByCountry),
      countryAvailability: countryAvailability(row.countryAvailability),
    });
  }
  return out;
}

function metadataRegionalUrls(
  metadata: Record<string, unknown> | null | undefined,
): Record<string, string> | null {
  if (!metadata || typeof metadata !== 'object') return null;
  return (
    parseRegionalUrls(metadata.regionalUrls) ??
    parseRegionalUrls(metadata.regional_urls) ??
    parseRegionalUrls(metadata.urlsByCountry)
  );
}

function commerceFor(
  url: string,
  source: StoredShoppingSource,
  hint: CandidateHint,
): { price: string | null; currency: string | null; availability: string | null } {
  if (source.metadata?.merchant_evidence_version === MERCHANT_EVIDENCE_VERSION) {
    const evidence = source.metadata.merchant_evidence;
    const pageVerified = Array.isArray(evidence) && evidence.some(e => e && typeof e === 'object'
      && e.state === 'PAGE_VERIFIED' && merchantUrlsMatch(e.url, url));
    if (!pageVerified || source.metadata.merchant_price_unverified === true) return { price: null, currency: null, availability: null };
  }
  if (hint.price) {
    return {
      price: hint.price,
      currency: hint.currency ?? null,
      availability: hint.availability ?? null,
    };
  }
  const offer = readOffer(source.metadata);
  if (offer && merchantUrlsMatch(offer.merchantUrl, url)) {
    return {
      price: offer.price,
      currency: offer.currency,
      availability: offer.availability ?? metadataAvailability(source.metadata),
    };
  }
  if (merchantUrlsMatch(source.merchantUrl, url)) {
    return {
      price: source.price,
      currency: source.currency,
      availability: hint.availability ?? metadataAvailability(source.metadata),
    };
  }
  return {
    price: null,
    currency: null,
    availability: hint.availability ?? null,
  };
}

function displayMerchant(url: string, source: StoredShoppingSource, hint: CandidateHint): string | null {
  if (hint.merchant) return hint.merchant;
  if (merchantUrlsMatch(source.merchantUrl, url) && source.merchant) return source.merchant;
  const offer = readOffer(source.metadata);
  if (offer?.merchant && merchantUrlsMatch(offer.merchantUrl, url)) return offer.merchant;
  const provider = (hint.shoppingProvider ?? classifyShoppingProvider(url, hint.sourceType as never)).toLowerCase();
  if (provider === 'official') return source.brand ? `${source.brand}` : 'Official store';
  if (provider && provider !== 'merchant') {
    return provider.charAt(0).toUpperCase() + provider.slice(1);
  }
  const fromHost = detectMerchantLabel(url);
  return fromHost === 'Merchant' ? null : fromHost;
}

export function listStoredShoppingDestinations(source: StoredShoppingSource, country?:string|null): StoredShoppingDestination[] {
  const regional = regionalEvidence(source);
  const stored: MerchantEvidence[] = Array.isArray(source.metadata?.merchant_evidence) ? source.metadata.merchant_evidence : [];
  const anchor = source.metadata?.merchant_identity_anchor;
  const hasAnchor = typeof anchor === 'string' && stored.some(e =>
    e?.state === 'PAGE_VERIFIED' && e.usable && e.pageRead === 'READ' && merchantUrlsMatch(e.url, anchor));
  const seen = new Set<string>();
  const out: StoredShoppingDestination[] = [];

  const push = (rawUrl: string | null | undefined, hint: CandidateHint = {}): void => {
    const url = validHttpUrl(rawUrl);
    if (!url) return;
    const evidence = [...stored, ...regional].find(e => e && e.usable === true && merchantUrlsMatch(e.url, url)
      && (e.state === 'PAGE_VERIFIED' || e.state === 'DISCOVERY_VERIFIED'
        && (!source.metadata?.merchant_requires_page_evidence || (hasAnchor && stored.includes(e)))));
    if (source.metadata?.merchant_evidence_version === MERCHANT_EVIDENCE_VERSION && !evidence) return;
    const key = normalizeMerchantUrl(url);
    if (!key) return;
    if(seen.has(key)) {
      const existing=out.find(row=>normalizeMerchantUrl(row.url)===key);
      if(existing && hint.countryAvailability && !Object.values(existing.countryAvailability??{}).some(value=>value===true||typeof value==='string'||Array.isArray(value)&&value.length))existing.countryAvailability=hint.countryAvailability;
      return;
    }
    seen.add(key);
    const commerce = commerceFor(url, source, hint);
    const shoppingProvider =
      hint.shoppingProvider ?? classifyShoppingProvider(url, hint.sourceType as never);
    const variant = evidence?.variant;
    const listing = variant?.status === 'unconfirmed';
    out.push({
      ...(verifiedExactMerchant(evidence) ? { verifiedExact: true } : {}),
      ...(variant ? { variant } : {}),
      offerId: shoppingOfferId(url),
      url,
      merchant: displayMerchant(url, source, hint),
      shoppingProvider,
      destinationType: hint.destinationType ?? 'merchant',
      price: listing ? null : commerce.price,
      currency: listing ? null : commerce.currency,
      availability: listing ? null : commerce.availability,
      regionalUrls: hint.regionalUrls ?? metadataRegionalUrls(source.metadata),
      countryAvailability: hint.countryAvailability,
    });
  };

  if (source.catalogProductId) {
    const configured = resolveShoppingSelectionForProduct(
      source.catalogProductId,
      source.metadata,
    ).selection.configuredBuyingUrl;
    push(configured, { destinationType: 'configured' });
  }


  for (const hint of readCandidates(source.metadata)) {
    push(hint.url, { ...hint, destinationType: 'merchant' });
  }

  const offer = readOffer(source.metadata);
  if (offer) {
    push(offer.merchantUrl, {
      destinationType: 'merchant',
      merchant: offer.merchant,
      price: offer.price,
      currency: offer.currency,
      availability: offer.availability,
    });
  }

  push(source.preferredShoppingUrl, { destinationType: 'preferred' });
  push(source.merchantUrl, {
    destinationType: 'merchant',
    merchant: source.merchant,
    price: source.price,
    currency: source.currency,
    availability: metadataAvailability(source.metadata),
  });

  // Existing raw/tracked destinations win URL-equivalent duplicates; regional
  // evidence may add suitability but must never strip affiliate query parameters.
  const comparison=(raw:string)=>{
    const parsed=new URL(canonicalizeProductUrl(raw));
    if(isAmazonMarketplaceHost(parsed.hostname))parsed.searchParams.delete('ascsubtag');
    return normalizeMerchantUrl(parsed.toString());
  };
  for(const evidence of regional){
    const equivalent=out.find(row=>comparison(row.url)===comparison(evidence.url));
    if(equivalent){
      if(!Object.values(equivalent.countryAvailability??{}).some(value=>value===true||typeof value==='string'||Array.isArray(value)&&value.length))equivalent.countryAvailability=evidence.countryAvailability;
    }else push(evidence.url,{countryAvailability:evidence.countryAvailability});
  }
  return rankCountryOffers(out.sort((a,b) => offerVariantRank(a.variant) - offerVariantRank(b.variant)),country);
}

/** Revalidate cached regional offers against current identity; never expose stale variants. */
function regionalEvidence(source:StoredShoppingSource) {
  const cache=source.metadata?.shopping_country_offers;
  if(!source.name || !cache || typeof cache!=='object')return [];
  const rows=Object.values(cache).flatMap((entry:unknown)=>entry && typeof entry==='object' && Array.isArray((entry as {evidence?:unknown}).evidence)?(entry as {evidence:MerchantEvidenceInput[]}).evidence:[]);
  return qualifyMerchantEvidenceSet(storedMerchantIdentity(source),rows,
    {requirePage:source.metadata?.merchant_requires_page_evidence===true}).filter(e=>e.usable);
}

export function eligibleDestination(row: StoredShoppingDestination, country?: string | null) {
  return !isUnavailableAvailability(row.availability) &&
    countrySuitability(row.url, country, row.countryAvailability, row.regionalUrls) !== 4;
}

export function findStoredShoppingDestination(
  source: StoredShoppingSource,
  offerId: string,
  country?: string | null,
): StoredShoppingDestination | null {
  const id = offerId.trim();
  if (!id) return null;
  return listStoredShoppingDestinations(source, country).find((row) => row.offerId === id && eligibleDestination(row, country)) ?? null;
}

const UNAVAILABLE = /out\s*of\s*stock|outofstock|unavailable|sold\s*out|not\s*available/i;

export function isUnavailableAvailability(value: string | null | undefined): boolean {
  return Boolean(value && UNAVAILABLE.test(value));
}

export function userFacingAvailability(value: string | null | undefined): string | null {
  const raw = text(value);
  if (!raw || raw.length > 40) return null;
  if (/^instock$/i.test(raw)) return 'In stock';
  if (/^outofstock$/i.test(raw)) return 'Out of stock';
  return raw;
}

/** Card badges expose only eligible hostnames, never affiliate or destination URLs. */
export function providerHosts(source: StoredShoppingSource, country?: string): string[] {
  const hosts = listStoredShoppingDestinations(source, country)
    .filter(destination => country ? eligibleDestination(destination, country) : !isUnavailableAvailability(destination.availability))
    .map(destination => new URL(destination.url).hostname);
  return [...new Set(hosts)];
}
