import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { analyticsHeaders } from '@/src/analytics/client';
import { newEventId } from '@/src/services/newEventId';
import { publicStashRequest, type StashItem } from '@/src/services/publicStashApi';
import { shoppableProductOffers, feedShopPresentation } from '@/src/ui/feedShop';
import type { ProductPageView } from '@/src/types/productPage';
export async function publicShoppingCountry(visitor: string) {
  // Mobile uses the same account-scoped snapshot as ProductPage. If the
  // account is still loading, let the server apply profile/locale precedence.
  let stored: string | null = null;
  if (Platform.OS === 'web') {
    stored = await AsyncStorage.getItem(`mystash.publicStash.country.${visitor}`).catch(() => null);
  } else if (visitor !== 'guest') {
    const service =
      require('@/src/services/commerceCountry') as typeof import('@/src/services/commerceCountry');
    if (service.getCommerceCountryOwner() === visitor)
      stored = service.getCachedCommerceCountry()?.country ?? null;
  }
  const country = stored && /^[A-Z]{2}$/.test(stored) ? stored : '',
    locale = Intl.DateTimeFormat().resolvedOptions().locale;
  return { country, locale, query: `country=${country}&locale=${encodeURIComponent(locale)}` };
}
type PublicOffer = ProductPageView['offers'][number] & {
  variant?: { status: 'matching' | 'unconfirmed' | 'alternative'; label: string };
};
export function publicShopOffers(offers: ProductPageView['offers']): PublicOffer[] {
  return shoppableProductOffers(offers);
}
export function publicShopPresentation(offers: PublicOffer[]) {
  return offers.some((offer) => !!offer.variant) ? 'sheet' : feedShopPresentation(offers.length);
}
export type ShopOptions = {
  visitor: string;
  discoveryLabel?: string;
  base: string;
  query: string;
  country: string;
  offers: PublicOffer[];
  discovery: boolean;
  presentation: 'direct' | 'sheet' | 'fallback';
};
/** Same offer filtering and single/multiple presentation rules as the native feed. */
export async function loadShopOptions(
  stash: string,
  item: Pick<StashItem, 'id' | 'namespace'>,
  visitor: string,
  signal?: AbortSignal,
  preview = false,
): Promise<ShopOptions> {
  const base = `/public-stashes/${encodeURIComponent(stash)}/products/${item.namespace === 'catalog' ? 'catalog' : 'discovered'}/${encodeURIComponent(item.id)}`;
  const { country, locale, query } = await publicShoppingCountry(visitor);
  const page = await publicStashRequest<
    Pick<ProductPageView, 'offers' | 'discovery'> & { commerceCountry?: string }
  >(
    `${base}/page?${query}&projection=offers${preview ? '&preview=1' : ''}`,
    { signal },
    visitor === 'guest' ? null : visitor,
  );
  const offers = publicShopOffers(page.offers);
  const resolvedCountry = page.commerceCountry || country;
  return {
    visitor,
    discoveryLabel: page.discovery?.label,
    base,
    query: `country=${encodeURIComponent(resolvedCountry)}&locale=${encodeURIComponent(locale)}`,
    country: resolvedCountry,
    offers,
    discovery: !!page.discovery,
    presentation: publicShopPresentation(offers),
  };
}
/** Only an explicitly selected, authorized offer may be resolved. Affiliate routing stays server-side. */
export async function resolveShopOption(options: ShopOptions, offerId?: string, signal?: AbortSignal) {
  if (offerId ? !options.offers.some((offer) => offer.id === offerId) : !options.discovery) return null;
  const eventId = newEventId(),
    choice = offerId ? `offerId=${encodeURIComponent(offerId)}` : 'discovery=1';
  return publicStashRequest<{ url: string; merchantName?: string | null }>(
    `${options.base}/outbound?format=json&${options.query}&${choice}&eventId=${eventId}`,
    { signal, headers: { ...analyticsHeaders(), 'x-mystash-outbound-id': eventId } },
    options.visitor === 'guest' ? null : options.visitor,
  );
}
