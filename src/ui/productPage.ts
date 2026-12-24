import type {
  ProductPageOffer,
  ProductPageRelatedMedia,
  ProductPageReviews,
  ProductPageSource,
  ProductPageSourceKind,
  ProductPageView,
} from '@/src/types/productPage';
import type { ProductAiReviewResult } from '@/src/types/productAiReview';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import type { CollectionViewModel } from '@/src/types/collection';
import { formatProductPrice } from '@/src/ui/collectionSections';
import { getYouTubeThumbnailUrl, getVideoUrlInfo } from '@/src/utils/videoUtils';

export const PRODUCT_PAGE_COPY = {
  buy: 'Buy now',
  viewListing: 'View',
  foundFrom: 'Found from',
  discovery: 'Your discovery',
  discoveryHint: 'You discovered this',
  discoveryTag: 'You found this',
  viewOriginal: 'View original',
  relatedMedia: 'Featured',
  reviews: 'Reviews',
  summary: 'Summary',
  likes: 'What people like',
  concerns: 'Common concerns',
  readReviews: 'Read full review',
  seeReviewSources: 'See review sources',
  viewSource: 'View source',
  similar: 'You might also like',
  details: 'Details',
  specs: 'Specifications',
  offers: 'Where to buy',
  pricesFrom: 'Prices from',
  bestPrice: 'Lowest listed item price',
  pricesCheckedNow: 'Prices checked just now',
  soldBy: 'Sold by',
  unavailable: 'Unavailable',
  loadError: 'Couldn’t load this product',
  retry: 'Retry',
  priceUpdating: 'Checking live price…',
  priceLive: 'Updated just now',
  priceStale: 'Last checked — not recently verified',
  detailsUpdating: 'Updating details…',
  inYourStash: 'In your Stash',
  aiInsight: 'Mystash insight',
  aiInsightTeaser: 'A clear take on what people are saying',
  aiInsightCta: 'Read the review',
} as const;

/** Poll interval while Product Page details are still being filled in. */
export const PRODUCT_PAGE_DETAILS_UPDATING_POLL_MS = 2500;

export function shouldPollProductPageDetails(
  page: Pick<ProductPageView, 'detailsUpdating'> | null | undefined,
): boolean {
  return page?.detailsUpdating === true;
}

export function productPagePath(
  productId: string,
  attrs?: { creatorOffer?: boolean; collectionTagId?: string | null; collectionId?: string | null; contentSourceId?: string | null; userImportId?: string | null; sourceType?: string | null; fromPublishedItems?: boolean },
): string {
  const id = productId.trim();
  const query = new URLSearchParams();
  if (attrs?.collectionId && !attrs.userImportId) {
    query.set('collectionId', attrs.collectionId);
    if (attrs.creatorOffer || attrs.collectionTagId) query.set('creatorOffer', '1');
    if (attrs.collectionTagId) query.set('collectionTagId', attrs.collectionTagId);
  }
  if (attrs?.contentSourceId?.trim()) query.set('contentSourceId', attrs.contentSourceId.trim());
  if (attrs?.userImportId?.trim()) query.set('userImportId', attrs.userImportId.trim());
  if (attrs?.userImportId?.trim() && attrs.sourceType === 'image') query.set('imageFind', '1');
  if (attrs?.fromPublishedItems) query.set('fromPublishedItems', '1');
  const suffix = query.toString();
  return `/product/${encodeURIComponent(id)}${suffix ? `?${suffix}` : ''}`;
}

export function productPagePriceLabel(page: Pick<ProductPageView, 'price' | 'currency'>): string | null {
  return formatProductPrice({
    id: 'price',
    catalogProductId: null,
    title: '',
    brand: null,
    merchant: null,
    heroImage: null,
    galleryImages: [],
    description: null,
    shortDescription: null,
    specifications: {},
    verificationStatus: 'UNRESOLVED',
    availability: null,
    price: page.price,
    currency: page.currency,
    lastVerifiedAt: null,
    metadataCompleteness: null,
  });
}

// Keep display confidence independent of action eligibility, price and product storage type.
export function listingUnavailable(availability?: string | null) {
  return /out\s*of\s*stock|unavailable|sold\s*out|not\s*available/i.test(availability ?? '');
}

export function productPageOfferCta(
  offer: Pick<ProductPageOffer, 'action' | 'verifiedExact' | 'variant'> & { availability?: string | null },
): string | null {
  if (offer.action !== 'buy' && offer.action !== 'listing') return null;
  // Live stock can change after the server issued the eligible action.
  if (listingUnavailable(offer.availability))
    return PRODUCT_PAGE_COPY.viewListing;
  return offer.verifiedExact === true && (!offer.variant || offer.variant.status === 'matching')
    ? PRODUCT_PAGE_COPY.buy
    : PRODUCT_PAGE_COPY.viewListing;
}

export function findListingOffer(listing: { label?: string; verifiedExact?: boolean; variant?: ProductPageOffer['variant'] }, exact: boolean) {
  return {
    action: 'listing' as const,
    // Find rows already display the variant in their qualification.
    verifiedExact: exact && (listing.verifiedExact ?? listing.label === 'Buy')
      && (!listing.variant || listing.variant.status === 'matching'),
  };
}

export function productPageAvailabilityLabel(offer: ProductPageOffer): string | null {
  if (offer.action === 'none' && !offer.availability) return PRODUCT_PAGE_COPY.unavailable;
  return offer.availability;
}

export function productPagePriceFreshnessLabel(
  freshness: 'loading' | 'live' | 'stale' | 'stored',
): string | null {
  if (freshness === 'loading') return PRODUCT_PAGE_COPY.priceUpdating;
  if (freshness === 'live') return PRODUCT_PAGE_COPY.priceLive;
  if (freshness === 'stale') return PRODUCT_PAGE_COPY.priceStale;
  return null;
}

export function productPageSections(page: ProductPageView): {
  offers: boolean;
  source: boolean;
  relatedMedia: boolean;
  featured: boolean;
  reviews: boolean;
  similar: boolean;
  description: boolean;
  specs: boolean;
} {
  const hasSource = Boolean(page.source);
  const hasRelated = page.relatedMedia.length > 0;
  return {
    offers: page.offers.length > 0,
    source: hasSource,
    relatedMedia: hasRelated,
    featured: hasSource || hasRelated,
    reviews: Boolean(page.reviews),
    similar: Boolean(page.shoppingProductId),
    description: Boolean(page.description?.trim()),
    specs: Object.keys(page.specifications).length > 0,
  };
}

type PriceCandidate = Pick<ProductPageOffer,'price'|'currency'|'variant'> & {
  comparisonKey?: string; freshness?: string; action?: ProductPageOffer['action'];
};

function pricedOffers(offers: PriceCandidate[]) {
  return offers.filter(o=>o.action!=='none' && (!o.variant || o.variant.status==='matching') &&
    /^\d+(?:\.\d+)?$/.test((o.price??'').trim()) && /^[A-Z]{3}$/.test(o.currency??''));
}

export function productPagePricesFromLabel(offers: PriceCandidate[]): string | null {
  const rows = pricedOffers(offers);
  if (rows.length !== 1) return null;
  const label = productPagePriceLabel(rows[0]!);
  return label ? `${PRODUCT_PAGE_COPY.pricesFrom} ${label}` : null;
}

export function productPageBestPriceLabel(offers: PriceCandidate[]): string | null {
  const rows = pricedOffers(offers);
  const first = rows[0];
  if (!first?.comparisonKey || rows.length<2 || rows.some(r=>r.freshness!=='live' ||
      r.comparisonKey!==first.comparisonKey || r.currency!==first.currency)) return null;
  const ordered = rows.sort((a,b)=>Number(a.price)-Number(b.price));
  if (Number(ordered[0]!.price)===Number(ordered[1]!.price)) return null;
  const label=productPagePriceLabel(ordered[0]!);
  return label ? `${PRODUCT_PAGE_COPY.bestPrice} ${label}` : null;
}

export function productPageBuyingFreshnessLine(
  freshnessList: ('loading' | 'live' | 'stale' | 'stored')[],
): string | null {
  if (freshnessList.some((f) => f === 'loading')) return PRODUCT_PAGE_COPY.priceUpdating;
  if (freshnessList.some((f) => f === 'live')) return PRODUCT_PAGE_COPY.pricesCheckedNow;
  if (freshnessList.some((f) => f === 'stale')) return PRODUCT_PAGE_COPY.priceStale;
  return null;
}

export function catalogViewFromProductPage(page: ProductPageView): CatalogProductViewModel {
  return {
    id: page.productId,
    // Catalogue shopping id when present; otherwise discovered id for on-demand AI Review.
    catalogProductId: page.shoppingProductId ?? page.productId,
    title: page.title,
    brand: page.brand,
    merchant: page.merchant,
    merchantProviders: page.offers.filter(o => o.action !== 'none').flatMap(o => o.merchantDomain ?? o.merchant ?? []),
    heroImage: page.heroImage,
    galleryImages: page.galleryImages,
    description: page.description,
    shortDescription: null,
    specifications: page.specifications,
    verificationStatus: 'UNRESOLVED',
    availability: null,
    price: page.price,
    currency: page.currency,
    lastVerifiedAt: null,
    metadataCompleteness: null,
    category: page.category,
  };
}

export function similarProductsQuery(page: ProductPageView): string | null {
  const brand = page.brand?.trim();
  const title = page.title.trim();
  if (brand && title) return `${brand} ${title}`;
  if (title) return title;
  return null;
}

export function productPageRatingLabel(reviews: ProductPageReviews): string | null {
  const rating = reviews.rating?.trim();
  if (!rating) return null;
  if (typeof reviews.reviewCount === 'number' && reviews.reviewCount > 0) {
    return `${rating} · ${reviews.reviewCount.toLocaleString()} reviews`;
  }
  return rating;
}

export function productAiReviewFromPage(page: ProductPageView): ProductAiReviewResult | null {
  const subjectId = page.shoppingProductId ?? page.productId;
  if (!page.reviews || !subjectId) return null;
  return {
    status: 'available',
    summary: {
      catalogProductId: subjectId,
      overview: page.reviews.overview,
      pros: page.reviews.likes,
      cons: page.reviews.concerns,
      sources: page.reviews.sources,
    },
  };
}

export function relatedMediaWatchLabel(kind: ProductPageSourceKind): string {
  if (kind === 'reel') return 'Watch on Instagram';
  if (kind === 'short') return 'Watch on YT';
  return 'Open link';
}

/** In-app reel path when discovery/featured media is a published collection. */
export function relatedMediaPath(item: Pick<ProductPageRelatedMedia, 'collectionId'>): string | null {
  const collectionId = item.collectionId?.trim();
  if (!collectionId || collectionId.startsWith('discovery:')) return null;
  return `/reel/${collectionId}`;
}

/** A Find's original source is evidence, even if the same URL has a Collection. */
export function featuredCollectionPath(
  item: ProductPageRelatedMedia,
  source: ProductPageSource | null,
): string | null {
  if (item.fromDiscovery && source?.userImportId) return null;
  return relatedMediaPath(item);
}

/** User-import / unbound source URL can play in-app when it is YT or IG. */
export function featuredSourceCanPlayInline(item: {
  url: string;
  collectionId?: string | null;
}): boolean {
  if (relatedMediaPath({ collectionId: item.collectionId ?? null })) return false;
  return getVideoUrlInfo(item.url).isValid;
}

export function discoverySourcePath(source: ProductPageSource): string | null {
  return relatedMediaPath(source);
}

export function discoveryWatchLabel(source: Pick<ProductPageSource, 'kind' | 'collectionId'>): string {
  if (source.collectionId?.trim()) return 'Play';
  return relatedMediaWatchLabel(source.kind);
}

/** Poster for discovery / featured tiles — stored thumb, else YouTube hqdefault. */
export function relatedMediaPosterUrl(item: {
  url: string;
  thumbnailUrl?: string | null;
}): string | null {
  const stored = item.thumbnailUrl?.trim();
  if (stored) return stored;
  return getYouTubeThumbnailUrl(item.url, 'high');
}

/** Build Featured rail: original discovery first (tagged), then other related media. */
export function featuredMediaFromPage(page: ProductPageView): ProductPageRelatedMedia[] {
  const out: ProductPageRelatedMedia[] = [];
  const source = page.source;
  if (source) {
    out.push({
      id: `discovery:${source.contentSourceId}`,
      kind: source.kind,
      label: source.label,
      url: source.url,
      title: source.title?.trim() || source.label,
      thumbnailUrl: source.thumbnailUrl ?? null,
      collectionId: source.collectionId,
      creator: null,
      views: 0,
      saves: 0,
      fromDiscovery: true,
    });
  }
  const sourceKey = source?.url ? mediaUrlKey(source.url) : '';
  for (const item of page.relatedMedia) {
    if (sourceKey && mediaUrlKey(item.url) === sourceKey) continue;
    if (source?.collectionId && item.collectionId === source.collectionId) {
      // Prefer the tagged discovery tile when the same collection is the source.
      continue;
    }
    out.push({ ...item, fromDiscovery: false });
  }
  return out;
}

function mediaUrlKey(url: string): string {
  const video = getVideoUrlInfo(url);
  const identity = video.videoId || video.postId;
  if (video.isValid && identity) return `${video.platform}:${identity}`;
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    parsed.search = '';
    parsed.hostname = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return parsed.toString();
  } catch {
    return url.trim().toLowerCase();
  }
}

/** Adapt Product Page related media into CollectionTile's CollectionViewModel. */
export function collectionViewFromRelatedMedia(
  item: ProductPageRelatedMedia,
): CollectionViewModel {
  return {
    collectionId: item.collectionId?.trim() || item.id,
    slug: item.id,
    title: item.title?.trim() || item.label,
    heroThumbnailUrl: relatedMediaPosterUrl(item),
    productCount: 0,
    publishedAt: null,
    creator: item.creator
      ? {
          id: item.creator.id,
          username: item.creator.username,
          displayName: item.creator.displayName,
          avatarUrl: item.creator.avatarUrl,
        }
      : {
          id: '',
          username: null,
          displayName: null,
          avatarUrl: null,
        },
    counters: {
      views: Math.max(0, Math.floor(item.views ?? 0)),
      saves: Math.max(0, Math.floor(item.saves ?? 0)),
    },
  };
}

export type { ProductPageRelatedMedia, ProductPageSource, ProductPageView };
