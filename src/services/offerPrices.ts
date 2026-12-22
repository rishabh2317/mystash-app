import { commerceScope } from './commerceCountry';
import { fetchLivePrices as requestPrices } from './livePricesApi';
import { createOfferCache } from './offerCache';
import type { OfferPrice } from '@/src/ui/offerPrice';

const prices = createOfferCache<{ country: string; results: OfferPrice[] }>(15_000);

export async function fetchLivePrices(id: string, attrs: NonNullable<Parameters<typeof requestPrices>[1]>) {
  const scope = commerceScope();
  const key = JSON.stringify([id, attrs.country ?? null]);
  const value = await prices.load(
    scope,
    key,
    async () => {
      const response = await requestPrices(id, attrs);
      if (response.productId !== id || response.country !== attrs.country || commerceScope() !== scope) {
        throw new Error('Shopping context changed');
      }
      // Keep display fields only. A price observation is never a redirect destination.
      const results = response.results.map(({ merchantUrl: _url, ...price }) => price);
      return { country: response.country, results };
    },
    ({ results }) =>
      results.length > 0 &&
      results.every((row) => row.source === 'live' && row.status === 'success' && !!row.price),
  );
  if (commerceScope() !== scope) throw new Error('Shopping context changed');
  return value;
}
