import type { SupabaseClient } from '@supabase/supabase-js';
import { imageAttributions } from '../user-import/media/attribution';
import { createCatalogService } from '../catalog/factory';
import { SupabaseCatalogRepository } from '../product-intelligence/catalog/SupabaseCatalogRepository';
import { SupabaseDiscoveredProductRepository } from '../discovered/SupabaseDiscoveredProductRepository';
import { CartService } from './CartService';
import { createCartItemRemapPort } from './catalogRemap';
import { SupabaseCartRepository } from './SupabaseCartRepository';
import { createDiscoveredProductService } from '../discovered/factory';
import type { CatalogCartPort, DiscoveredCartPort } from './ports';

export function createCatalogCartPort(admin: SupabaseClient): CatalogCartPort {
  const catalog = createCatalogService(admin);
  return {
    resolveActiveProduct: (id) => catalog.resolveActiveProduct(id),
    getById: (id) => catalog.getById(id),
    getProductsByIds: ids => new SupabaseCatalogRepository(admin).findByIds(ids),
  };
}

export function createCartService(
  admin: SupabaseClient,
  catalogPort?: CatalogCartPort,
  discoveredPort?: DiscoveredCartPort,
): CartService {
  const discovered = discoveredPort ?? {
    getByIds: (ids: string[]) => new SupabaseDiscoveredProductRepository(admin).findByIds(ids),
    getById: (id) => createDiscoveredProductService(admin).getById(id),
  };
  return new CartService(
    new SupabaseCartRepository(admin),
    catalogPort ?? createCatalogCartPort(admin),
    discovered,
    (owner,ids)=>imageAttributions(admin,owner,ids),
    async ids => {
      const studios = new Set(ids);
      if (!studios.size) return studios;
      // Legacy Studio rows have only the collection ID. Unknown origins must never
      // silently route to a generic merchant when an attribution lookup fails.
      const {data,error}=await admin.from('collections').select('id,origin_platform').in('id',[...studios]);
      if (!error) for (const row of data ?? []) if (row.origin_platform !== 'collection') studios.delete(row.id);
      return studios;
    },
  );
}

export function createCartItemRemap(admin: SupabaseClient) {
  return createCartItemRemapPort(createCartService(admin));
}

export { CartService, CartServiceError } from './CartService';
export { InMemoryCartRepository } from './InMemoryCartRepository';
export { createCartItemRemapPort } from './catalogRemap';
export type { CatalogCartPort } from './ports';
