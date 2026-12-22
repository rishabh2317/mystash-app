import { supabase } from './supabase';
import {
  commerceScope,
  getCachedCommerceCountry,
  getCommerceCountry,
  getCommerceCountryOwner,
} from './commerceCountry';
import { createOfferCache } from './offerCache';
import { hydrateOffers, hydrateProductPage } from './productPageMap';
import type { ProductPageOffer, ProductPageView } from '@/src/types/productPage';

export class ProductPageApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = 'ProductPageApiError';
  }
}

const cache = createOfferCache<ProductPageOffer[]>();
type Attributes = { country?: string | null; contentSourceId?: string | null; userImportId?: string | null };

async function requestProduct(id: string, attrs: Attributes, offersOnly: boolean) {
  const preview = __DEV__ && offersOnly && process.env.EXPO_PUBLIC_DEV_OFFERS_URL;
  const base =
    preview && /^http:\/\/127\.0\.0\.1:\d+$/.test(preview)
      ? preview
      : process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL?.replace(/\/$/, '');
  if (!base) throw new ProductPageApiError('Mystash product service is not configured.', 500);
  if (!id) throw new ProductPageApiError('Product id is required', 400);
  const scope = commerceScope();
  const query = new URLSearchParams();
  if (attrs.country) query.set('country', attrs.country);
  if (offersOnly) query.set('projection', 'offers');
  if (attrs.contentSourceId?.trim()) query.set('contentSourceId', attrs.contentSourceId.trim());
  if (attrs.userImportId?.trim()) query.set('userImportId', attrs.userImportId.trim());
  const {
    data: { session },
  } = await supabase.auth.getSession();
  assertScope(scope);
  if ((session?.user.id ?? null) !== (getCommerceCountryOwner() ?? null)) {
    throw new ProductPageApiError('Account changed. Try again.', 409);
  }
  const res = await fetch(`${base}/products/${encodeURIComponent(id)}/page?${query}`, {
    headers: {
      Accept: 'application/json',
      ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
  });
  if (!res.ok)
    throw new ProductPageApiError(
      res.status === 404 ? 'Product not found' : 'Product request failed (' + res.status + ')',
      res.status,
    );
  const body = await res.json();
  assertScope(scope);
  return body;
}

function assertScope(scope: string) {
  if (scope !== commerceScope()) throw new ProductPageApiError('Shopping region or account changed.', 409);
}

async function countryForRequest() {
  const owner = getCommerceCountryOwner();
  const { country } = await getCommerceCountry();
  if (owner !== getCommerceCountryOwner() || country !== getCachedCommerceCountry()?.country) {
    throw new ProductPageApiError('Shopping region or account changed.', 409);
  }
  return country;
}

function reusable(offers: ProductPageOffer[]) {
  return !offers.some((o) => o.findAction) && offers.some((o) => o.action !== 'none');
}

export function peekProductOffers(id: string) {
  return cache.peek(commerceScope(), id.trim());
}

export async function fetchProductOffers(productId: string): Promise<ProductPageOffer[]> {
  const id = productId.trim();
  const country = await countryForRequest();
  const scope = commerceScope();
  let updating = false;
  const rows = await cache.load(
    scope,
    id,
    async () => {
      const body = await requestProduct(id, { country }, true);
      if (!Array.isArray(body?.offers) || (body.country && body.country !== country)) {
        throw new ProductPageApiError('Invalid shopping options.', 502);
      }
      // Old servers ignore projection and return a full page. Only retain the offer fields.
      updating = Boolean(body.detailsUpdating);
      return hydrateOffers(body.offers);
    },
    (offers) => !updating && reusable(offers),
  );
  assertScope(scope);
  return rows;
}

export async function fetchProductPage(productId: string, attrs: Attributes = {}): Promise<ProductPageView> {
  const id = productId.trim();
  const country = attrs.country ?? (await countryForRequest());
  const scope = commerceScope();
  const page = hydrateProductPage(await requestProduct(id, { ...attrs, country }, false));
  if (!page) throw new ProductPageApiError('Product data was incomplete.', 500);
  // Owner-bound Find actions are never reusable as generic catalog offers.
  if (
    !attrs.contentSourceId &&
    !attrs.userImportId &&
    country === getCachedCommerceCountry()?.country &&
    scope === commerceScope() &&
    !page.detailsUpdating &&
    reusable(page.offers)
  ) {
    cache.put(scope, id, page.offers);
  }
  return page;
}
