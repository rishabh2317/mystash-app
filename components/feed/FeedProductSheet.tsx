import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { ShoppingOptionsSheet, type OfferDisplay } from '@/components/commerce/ShoppingOptionsSheet';
import { mapFeedProductToCatalogViewModel } from '@/src/mappers/feedProductMapper';
import type { Product, Video } from '@/src/mocks/videos';
import { fetchLivePrices } from '@/src/services/livePricesApi';
import { fetchProductPage } from '@/src/services/productPageApi';
import { openProductShopping } from '@/src/services/shoppingClick';
import type { LivePriceResult } from '@/src/types/livePrices';
import type { ProductPageOffer } from '@/src/types/productPage';
import {
  FEED_SHOP_COPY,
  feedShopPresentation,
  shoppableProductOffers,
} from '@/src/ui/feedShop';
type Props = {
  video: Video | null;
  product: Product | null;
  visible: boolean;
  onClose: () => void;
  measurementSurface?: 'product' | 'find';
  /** Find can reference a discovered product that is not a catalog product. */
  shoppingProductId?: string;
};

function mergeLiveOffer(
  base: ProductPageOffer,
  live: LivePriceResult | undefined,
  loading: boolean,
): OfferDisplay {
  if (base.variant?.status === 'unconfirmed') return { ...base, freshness: 'stored' };
  if (loading && !live) return { ...base, freshness: 'loading' };
  if (!live) return { ...base, freshness: 'stored' };
  if (live.source === 'live' && live.status === 'success' && live.price) {
    return {
      ...base,
      price: live.price,
      currency: live.currency ?? base.currency,
      availability: live.availability ?? base.availability,
      merchant: live.merchantName ?? base.merchant,
      freshness: 'live',
    };
  }
  return {
    ...base,
    price: live.price ?? base.price,
    currency: live.currency ?? base.currency,
    availability: live.availability ?? base.availability,
    merchant: live.merchantName ?? base.merchant,
    freshness: 'stale',
  };
}

/**
 * Home / focused-reel product shop.
 * One merchant → merchant-browser directly (no sheet).
 * Multiple → compact buy-options sheet with live prices when available.
 */
export function FeedProductSheet({ video, product, visible, onClose, measurementSurface, shoppingProductId }: Props) {
  const thin = useMemo(
    () => (product ? mapFeedProductToCatalogViewModel(product) : null),
    [product],
  );
  const productId = shoppingProductId?.trim() || thin?.catalogProductId?.trim() || null;
  const [offers, setOffers] = useState<ProductPageOffer[]>([]);
  const [liveByOfferId, setLiveByOfferId] = useState<Record<string, LivePriceResult>>({});
  const [pricesLoading, setPricesLoading] = useState(false);
  const [sheetReady, setSheetReady] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const videoRef = useRef(video);
  videoRef.current = video;

  const openShopping = useCallback(async (offerId: string | null, catalogId: string) => {
    const v = videoRef.current;
    try {
      await openProductShopping({
        catalogProductId: catalogId,
        measurementSurface,
        offerId,
        collectionId: v?.collection_id ?? null,
        videoId: v?.id ?? null,
        creatorId: v?.curator_id ?? null,
      });
    } catch {
      Alert.alert('Error', FEED_SHOP_COPY.openError);
    }
  }, [measurementSurface]);

  useEffect(() => {
    if (!visible || !product) {
      setOffers([]);
      setLiveByOfferId({});
      setPricesLoading(false);
      setSheetReady(false);
      return;
    }
    const shopId = shoppingProductId?.trim() || product.catalog_product_id?.trim() || null;
    if (!shopId) {
      Alert.alert('Link unavailable', FEED_SHOP_COPY.noMerchants);
      onCloseRef.current();
      return;
    }

    let cancelled = false;
    setSheetReady(false);
    setOffers([]);
    setLiveByOfferId({});

    void (async () => {
      try {
        const page = await fetchProductPage(shopId);
        if (cancelled) return;
        const shoppable = shoppableProductOffers(page.offers);
        const mode = feedShopPresentation(shoppable.length, Boolean(shoppable[0]?.variant));
        if (mode === 'direct') {
          await openShopping(shoppable[0]?.id ?? null, shopId);
          if (!cancelled) onCloseRef.current();
          return;
        }
        if (mode === 'fallback') {
          await openShopping(null, shopId);
          if (!cancelled) onCloseRef.current();
          return;
        }
        setOffers(shoppable);
        setSheetReady(true);
        if (!product.catalog_product_id?.trim() || !shoppable.some(offer => offer.variant?.status !== 'unconfirmed')) return;
        setPricesLoading(true);
        try {
          const live = await fetchLivePrices(shopId);
          if (cancelled) return;
          const map: Record<string, LivePriceResult> = {};
          for (const row of live.results) map[row.offerId] = row;
          setLiveByOfferId(map);
        } catch {
          /* stored offer prices remain */
        } finally {
          if (!cancelled) setPricesLoading(false);
        }
      } catch {
        if (cancelled) return;
        await openShopping(null, shopId);
        if (!cancelled) onCloseRef.current();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [visible, product, openShopping, shoppingProductId]);

  const displayOffers = useMemo(
    () => offers.map((offer) => mergeLiveOffer(offer, liveByOfferId[offer.id], pricesLoading)),
    [offers, liveByOfferId, pricesLoading],
  );

  const onOfferPress = useCallback(
    async (offerId: string) => {
      if (!productId) return;
      await openShopping(offerId, productId);
      onClose();
    },
    [productId, onClose, openShopping],
  );

  if (!visible || !sheetReady || displayOffers.length < 2) return null;
  return <ShoppingOptionsSheet title={thin?.title} offers={displayOffers} onOfferPress={onOfferPress} onClose={onClose} />;
}
