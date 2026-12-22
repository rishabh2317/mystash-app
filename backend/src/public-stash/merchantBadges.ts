import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseCatalogRepository } from '../product-intelligence/catalog/SupabaseCatalogRepository';
import { SupabaseDiscoveredProductRepository } from '../discovered/SupabaseDiscoveredProductRepository';
import {
  catalogShoppingSource,
  discoveredShoppingSource,
  providerHosts,
} from '../shopping/storedDestinations';
import type { StashItem } from './contracts';

// Input is the server-authorized page, never IDs supplied by the visitor.
// No product discovery, affiliate resolution or live pricing during list reads.
export async function withMerchantBadges<T extends StashItem>(db: SupabaseClient, items: T[], country: string) {
  const ids = (namespace: StashItem['namespace']) =>
    items.filter((item) => item.namespace === namespace).map((item) => item.id);
  const [catalog, discovered] = await Promise.all([
    new SupabaseCatalogRepository(db).findByIds(ids('catalog')),
    new SupabaseDiscoveredProductRepository(db).findByIds(ids('discovered')),
  ]);
  return items.map((item) => {
    const product = catalog.get(item.id);
    const finding = discovered.get(item.id);
    const source =
      item.namespace === 'catalog' && product?.status === 'ACTIVE'
        ? catalogShoppingSource(product)
        : item.namespace === 'discovered' && finding?.internalStatus === 'ACTIVE'
          ? discoveredShoppingSource(finding)
          : null;
    return { ...item, merchantProviders: source ? providerHosts(source, country) : [] };
  });
}
