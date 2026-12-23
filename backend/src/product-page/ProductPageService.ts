import { productPhotoUrl } from '../product-observation/productPhoto';
import { publicImageUrl } from '../public-stash/publicMedia';
import { discoveryDestination, storedBrandEvidence } from '../shopping/discoveryDestination';
import {countryOfferRefreshPending,type CountryOfferService} from '../shopping/CountryOfferService';
import {resolveCountryCode} from '../merchant-pricing/country';
import type { CatalogProduct } from '../product-intelligence/domain/types';
import { resolvePersistableCategory } from '../product-intelligence/domain/categoryTaxonomy';
import type { DiscoveredProductRecord } from '../discovered/domain/types';
import {
  catalogShoppingSource,
  discoveredShoppingSource,
  listStoredShoppingDestinations,
} from '../shopping/storedDestinations';
import {
  extractGallery,
  extractSpecifications,
  mapContentSourceToPageSource,
} from './domain/map';
import {
  contentSourceToRelatedMedia,
  finalizeRelatedMedia,
  isUsableMediaUrl,
  mediaIdentityKey,
} from './domain/media';
import { pageLevelPrice, projectPageOffers } from './domain/offers';
import { detailsUpdatingFromMetadata } from './domain/detailsUpdating';
import type {
  ProductPageQuery,
  ProductPageRelatedMedia,
  ProductPageSource,
  ProductPageView,
} from './domain/types';
import {
  emptyReviewPort,
  type ProductPageCatalogPort,
  type ProductPageContentSourcePort,
  type ProductPageDiscoveredPort,
  type ProductPageRelatedMediaPort,
  type ProductPageReviewPort,
  type ProductPageShopPort,
} from './ports';

export class ProductPageServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number = 400,
  ) {
    super(message);
    this.name = 'ProductPageServiceError';
  }
}

const RELATED_MEDIA_LIMIT = 6;

/**
 * Shared identity projection. Optional regional discovery updates only shopping-cache metadata.
 */
export class ProductPageService {
  constructor(
    private readonly catalog: ProductPageCatalogPort,
    private readonly discovered: ProductPageDiscoveredPort,
    private readonly contentSources: ProductPageContentSourcePort,
    private readonly shop: ProductPageShopPort,
    private readonly relatedMedia: ProductPageRelatedMediaPort,
    private readonly reviews: ProductPageReviewPort = emptyReviewPort,
    private readonly countryOffers?:Pick<CountryOfferService,'resolve'|'isPending'>|null,
  ) {}

  // The page and the lightweight sheet must resolve the same identity, country and evidence.
  private async resolveOffers(productId: string, query: ProductPageQuery) {
    const id = productId.trim();
    if (!id) throw new ProductPageServiceError('Product id is required', 400);

    const country = resolveCountryCode({ explicit: query.country });
    const refresh = !query.publicRead && !query.findOffersReady;
    const catalogProduct = await this.catalog.resolveActiveProduct(id);
    if (catalogProduct && catalogProduct.status !== 'HIDDEN') {
      const metadata = refresh && this.countryOffers
        ? await this.countryOffers.resolve({ ...catalogProduct, kind: 'catalog', source: catalogShoppingSource(catalogProduct) }, country)
        : catalogProduct.metadata;
      const product = { ...catalogProduct, metadata };
      const offers = projectPageOffers(listStoredShoppingDestinations(catalogShoppingSource(product), country), 'buy', country);
      const detailsUpdating = refresh && !!this.countryOffers&&(this.countryOffers.isPending('catalog',product.id,country)||countryOfferRefreshPending(product.metadata,country));
      return { kind: 'catalog' as const, product, offers, country, detailsUpdating };
    }

    const discoveredProduct = await this.discovered.getById(id);
    if (discoveredProduct && discoveredProduct.internalStatus === 'ACTIVE') {
      const metadata = refresh && this.countryOffers
        ? await this.countryOffers.resolve({ ...discoveredProduct, kind: 'discovered', source: discoveredShoppingSource(discoveredProduct) }, country)
        : discoveredProduct.metadata;
      const product = { ...discoveredProduct, metadata };
      const offers = projectPageOffers(listStoredShoppingDestinations(discoveredShoppingSource(product), country), 'listing', country);
      const detailsUpdating = refresh && ((!!this.countryOffers&&(this.countryOffers.isPending('discovered',product.id,country)||countryOfferRefreshPending(product.metadata,country)))||detailsUpdatingFromMetadata(product.metadata));
      return { kind: 'discovered' as const, product, offers, country, detailsUpdating };
    }

    throw new ProductPageServiceError('Product not found', 404);
  }

  async getOffers(productId: string, query: ProductPageQuery = {}) {
    const { offers, country, detailsUpdating } = await this.resolveOffers(productId, query);
    return { offers, country, ...(detailsUpdating && { detailsUpdating }) };
  }

  async getPublicShopOptions(productId: string, country: string) {
    const resolved = await this.resolveOffers(productId, { country, publicRead: true });
    const { product, offers } = resolved;
    return {
      offers,
      commerceCountry: resolved.country,
      discovery: discoveryDestination({
        name: product.name, brand: product.brand, country: resolved.country, evidence: storedBrandEvidence(product),
      }),
    };
  }

  async getPage(productId: string, query: ProductPageQuery = {}): Promise<ProductPageView> {
    const resolved = await this.resolveOffers(productId, query);
    const { offers, country, detailsUpdating } = resolved;
    return resolved.kind === 'catalog'
      ? this.fromCatalog(resolved.product, query, offers, country, detailsUpdating)
      : this.fromDiscovered(resolved.product, query, offers, country, detailsUpdating);
  }

  private async fromCatalog(
    product: CatalogProduct,
    query: ProductPageQuery,
    offers: ProductPageView['offers'],
    country: string,
    detailsUpdating: boolean,
  ): Promise<ProductPageView> {
    const canShop = offers.some((offer) => offer.action !== 'none') || this.shop.canShopCatalog(product);
    const listed = pageLevelPrice(offers, { price: product.price, currency: product.currency });
    const { source, relatedMedia } = await this.resolveMedia({
      catalogProductId: product.id,
      discoveredProductId: null,
      query,
    });
    const reviews = await this.reviews.findReady(product.id).catch(() => null);

    const image = query.publicRead ? publicImageUrl(product.imageUrl) : product.imageUrl;
    const heroImage = image ? productPhotoUrl(image) : null;
    return {
      productId: product.id,
      shoppingProductId: product.id,
      title: product.name,
      brand: product.brand,
      category: resolvePersistableCategory(product.category) ?? product.category ?? null,
      heroImage,
      galleryImages: (query.publicRead ? extractGallery(product.metadata,product.imageUrl).map(publicImageUrl).filter((url):url is string=>!!url) : extractGallery(product.metadata, product.imageUrl)).map(productPhotoUrl),
      price: listed.price,
      currency: listed.currency,
      merchant: product.merchant,
      description: product.description,
      specifications: extractSpecifications(product.metadata),
      offers,
      discovery:discoveryDestination({name:product.name,brand:product.brand,country, evidence:storedBrandEvidence(product)}),
      canShop,
      source,
      relatedMedia,
      reviews,
      compareAvailable: false,
      detailsUpdating,
    };
  }

  private async fromDiscovered(
    product: DiscoveredProductRecord,
    query: ProductPageQuery,
    offers: ProductPageView['offers'],
    country: string,
    detailsUpdating: boolean,
  ): Promise<ProductPageView> {
    const listed = pageLevelPrice(offers, { price: product.price, currency: product.currency });
    const { source, relatedMedia } = await this.resolveMedia({
      catalogProductId: product.catalogProductId,
      discoveredProductId: product.id,
      query,
    });
    const reviews = product.catalogProductId
      ? await this.reviews.findReady(product.catalogProductId).catch(() => null)
      : null;

    const image = query.publicRead ? publicImageUrl(product.imageUrl) : product.imageUrl;
    const heroImage = image ? productPhotoUrl(image) : null;
    return {
      productId: product.id,
      // Catalogue id when linked — ShoppingResolver + AI review. Listing-only stays null.
      shoppingProductId: product.catalogProductId,
      title: product.name,
      brand: product.brand,
      category: resolvePersistableCategory(product.category) ?? product.category,
      heroImage,
      galleryImages: heroImage ? [heroImage] : [],
      price: listed.price,
      currency: listed.currency,
      merchant: product.merchant,
      description: null,
      specifications: extractSpecifications(product.metadata),
      offers,
      discovery:discoveryDestination({name:product.name,brand:product.brand,country, evidence:storedBrandEvidence(product)}),
      canShop: offers.some((offer) => offer.action !== 'none'),
      source,
      relatedMedia,
      reviews,
      compareAvailable: false,
      detailsUpdating,
    };
  }

  private async resolveMedia(input: {
    catalogProductId: string | null;
    discoveredProductId: string | null;
    query: ProductPageQuery;
  }): Promise<{ source: ProductPageSource | null; relatedMedia: ProductPageRelatedMedia[] }> {
    if (input.query.publicRead) return {source:null,relatedMedia:[]};
    if (input.query.publicMediaOnly) return {source:null,relatedMedia:input.catalogProductId ? await this.relatedMedia.listForCatalogProduct(input.catalogProductId,RELATED_MEDIA_LIMIT).catch(()=>[]) : []};
    const userImportId = input.query.userImportId ?? null;
    const allBoundIds = await this.contentSources.listBoundSourceIds({
      catalogProductId: input.catalogProductId,
      discoveredProductId: input.discoveredProductId,
    });

    const boundIds=input.query.ownedContentSourceId ? allBoundIds.filter(id=>id===input.query.ownedContentSourceId) : allBoundIds;
    let source: ProductPageSource | null = null;
    const preferred = input.query.contentSourceId?.trim();
    if (preferred) {
      const record = await this.contentSources.getById(preferred);
      if (record && !record.ownerId && record.mediaKind!=='IMAGE' && isUsableMediaUrl(record.canonicalUrl)) {
        source = mapContentSourceToPageSource(record, userImportId);
      }
    }
    if (!source) {
      for (const id of boundIds) {
        const record = await this.contentSources.getById(id);
        if (record && !record.ownerId && record.mediaKind!=='IMAGE' && isUsableMediaUrl(record.canonicalUrl)) {
          source = mapContentSourceToPageSource(record, userImportId);
          break;
        }
      }
    }

    const gathered: ProductPageRelatedMedia[] = [];
    if (source) {
      try {
        gathered.push(...(await this.relatedMedia.listMatchingUrls([source.url], 1)));
      } catch {
        /* collection match for discovery is optional */
      }
    }
    if (input.catalogProductId) {
      try {
        gathered.push(
          ...(await this.relatedMedia.listForCatalogProduct(input.catalogProductId, RELATED_MEDIA_LIMIT)),
        );
      } catch {
        /* published collection media is optional */
      }
    }

    const otherSources = [];
    for (const id of boundIds) {
      if (id === source?.contentSourceId) continue;
      const record = await this.contentSources.getById(id);
      if (!record || record.ownerId || record.mediaKind==='IMAGE' || !isUsableMediaUrl(record.canonicalUrl)) continue;
      otherSources.push(record);
    }
    if (otherSources.length > 0) {
      try {
        gathered.push(
          ...(await this.relatedMedia.listMatchingUrls(
            otherSources.map((row) => row.canonicalUrl!),
            RELATED_MEDIA_LIMIT,
          )),
        );
      } catch {
        /* collection URL matches are optional */
      }
      for (const record of otherSources) {
        const mapped = contentSourceToRelatedMedia(record);
        if (mapped) gathered.push(mapped);
      }
    }

    // Prefer in-app reel playback when discovery is already a published collection.
    if (source && !source.collectionId) {
      const sourceKey = mediaIdentityKey(source.url);
      const match = gathered.find(
        (item) =>
          Boolean(item.collectionId) &&
          (item.url === source!.url ||
            (Boolean(sourceKey) && mediaIdentityKey(item.url) === sourceKey)),
      );
      if (match?.collectionId) {
        source = {
          ...source,
          collectionId: match.collectionId,
          title: source.title ?? match.title,
        };
      }
    }

    return { source, relatedMedia: finalizeRelatedMedia(gathered, source, RELATED_MEDIA_LIMIT) };
  }
}
