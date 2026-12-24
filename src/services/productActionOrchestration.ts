import { useCallback } from 'react';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { useRouter } from 'expo-router';

import { useAuth } from '@/contexts/AuthContext';
import { useCartOptional } from '@/contexts/CartContext';
import { buildAddToCartLoginHref } from '@/src/navigation/authIntent';
import { requestAddToCart, requestRemoveFromCart } from '@/src/services/cartBoundary';
import { openProductShopping } from '@/src/services/shoppingClick';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import { catalogProductInBag } from '@/src/ui/bagMembership';

/**
 * Parent/orchestration helpers for Product callbacks.
 * ProductCard / ProductDetailsSheet must never call these hooks themselves.
 */

export function useProductBuyHandler() {
  return useCallback(async (product: CatalogProductViewModel) => {
    if (!product.catalogProductId) {
      Alert.alert('Link unavailable', 'No shopping destination is available for this product yet.');
      return;
    }
    try {
      await openProductShopping({ catalogProductId: product.catalogProductId });
    } catch {
      Alert.alert('Error', 'Could not open the product link.');
    }
  }, []);
}

export type AddToCartOutcome = 'added' | 'removed' | 'login' | 'unavailable';

/**
 * Auth-gated Add to Bag boundary (Cart API internally).
 * Authenticated → Cart API via boundary / CartContext.
 * Already in Bag → remove (same control toggles).
 * Unauthenticated → Login with route intent (OD-12).
 * Does not Alert on success; callers own pending → success | error visuals.
 */
export function useProductAddToCartHandler() {
  const { user } = useAuth();
  const cart = useCartOptional();
  const router = useRouter();

  return useCallback(
    async (product: CatalogProductViewModel, collectionId?: string | null): Promise<AddToCartOutcome> => {
      if (!product.catalogProductId) {
        return 'unavailable';
      }
      const origin = product.studioCollectionId ?? collectionId;
      const { collectionTagId, videoProductId } = product;
      if ((collectionTagId || videoProductId) && !origin) return 'unavailable';
      if (user) {
        const id = product.catalogProductId;
        try {
          const inBag = cart?.hasProduct ? await cart.hasProduct(id) : catalogProductInBag(cart?.items ?? [], id);
          if (inBag) {
            await (cart ? cart.removeItem(id, 'user_remove') : requestRemoveFromCart(id));
            return 'removed';
          }
          const source = origin ? {
            surface: 'COLLECTION' as const, collectionId: origin,
            collectionProductTagId: collectionTagId, videoProductId,
          } : undefined;
          await (cart ? cart.addItem(id, source) : requestAddToCart(id, source));
          return 'added';
        } catch {
          return 'unavailable';
        }
      }
      const loginHref = buildAddToCartLoginHref(product.catalogProductId, origin, collectionTagId, videoProductId);
      if (!loginHref) {
        return 'unavailable';
      }
      router.push(loginHref);
      return 'login';
    },
    [cart, router, user],
  );
}
