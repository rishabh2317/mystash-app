import type { ProductPageOffer } from '@/src/types/productPage';
import type { LivePriceResult, OfferPriceFreshness } from '@/src/types/livePrices';

export type OfferPrice = Omit<LivePriceResult, 'merchantUrl'>;
export type OfferDisplay = ProductPageOffer & {
  comparisonKey?: string;
  checkedAt?: string | null;
  freshness: OfferPriceFreshness;
};

export function mergeLiveOffer(
  base: ProductPageOffer,
  live: OfferPrice | undefined,
  loading: boolean,
): OfferDisplay {
  if (base.findAction || base.action === 'none' || base.variant?.status === 'unconfirmed')
    return { ...base, freshness: 'stored' };
  if (live?.offerId !== base.id) live = undefined;
  if (loading && !live) {
    return { ...base, freshness: 'loading' };
  }
  if (!live) {
    return { ...base, freshness: 'stored' };
  }
  if (live.source === 'live' && live.status === 'success' && live.price) {
    return {
      ...base,
      price: live.price,
      currency: live.currency ?? base.currency,
      availability: live.availability ?? base.availability,
      merchant: live.merchantName ?? base.merchant,
      freshness: 'live',
      comparisonKey: live.comparisonKey,
      checkedAt: live.fetchedAt,
    };
  }
  return {
    ...base,
    price: live.price ?? base.price,
    currency: live.price ? (live.currency ?? base.currency) : base.currency,
    availability: live.availability ?? base.availability,
    merchant: live.merchantName ?? base.merchant,
    freshness: 'stale',
  };
}
