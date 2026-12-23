import {
  eligibleDestination,
  userFacingAvailability,
  type StoredShoppingDestination,
} from '../../shopping/storedDestinations';
import type { ProductPageOffer, ProductPageOfferAction } from './types';

export function projectPageOffers(
  destinations: StoredShoppingDestination[],
  action: Exclude<ProductPageOfferAction, 'none'>,
  country?: string | null,
): ProductPageOffer[] {
  const offers: ProductPageOffer[] = [];
  for (const dest of destinations) {
    const unavailable = !eligibleDestination(dest, country);
    // Missing price must not drop a valid merchant destination.
    offers.push({
      id: dest.offerId,
      ...(!unavailable && dest.verifiedExact ? { verifiedExact: true } : {}),
      ...(dest.variant ? { variant: dest.variant } : {}),
      merchant: dest.merchant,
      merchantDomain: new URL(dest.url).hostname,
      price: dest.price,
      currency: dest.currency,
      availability: userFacingAvailability(dest.availability),
      action: unavailable ? 'none' : dest.variant?.status === 'unconfirmed' ? 'listing' : action,
    });
  }
  return offers;
}

export function pageLevelPrice(
  offers: ProductPageOffer[],
  fallback: { price: string | null; currency: string | null },
): { price: string | null; currency: string | null } {
  if (offers.length > 1 || (offers[0]?.variant && offers[0].variant.status !== 'matching')) {
    return { price: null, currency: null };
  }
  return fallback;
}
