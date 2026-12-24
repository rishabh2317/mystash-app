import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { ShoppingOptionsSheet } from '@/components/commerce/ShoppingOptionsSheet';
import { fetchLivePrices } from '@/src/services/offerPrices';
import { fetchProductOffers, peekProductOffers, ProductPageApiError } from '@/src/services/productPageApi';
import { commerceScope, getCachedCommerceCountry } from '@/src/services/commerceCountry';
import { openProductShopping } from '@/src/services/shoppingClick';
import { mergeLiveOffer, type OfferPrice } from '@/src/ui/offerPrice';
import type { ProductPageOffer } from '@/src/types/productPage';
import { FEED_SHOP_COPY, feedShopPresentation, shoppableProductOffers } from '@/src/ui/feedShop';

type Props = {
  creatorOffer?: boolean;
  tagId?: string;
  videoProductId?: string;
  thumbnail?: React.ReactNode;
  productId?: string;
  title?: string;
  imageUrl?: string | null;
  catalogPrices: boolean;
  collectionId?: string | null;
  creatorId?: string | null;
  videoId?: string | null;
  measurementSurface?: 'product' | 'find';
  onClose: () => void;
};

function initialChoices(id?: string) {
  const rows = shoppableProductOffers(id ? peekProductOffers(id) ?? [] : []);
  return feedShopPresentation(rows.length, Boolean(rows[0]?.variant)) === 'sheet' ? rows : [];
}

// Mount for the active selection only. Closing cancels any pending navigation.
export function CatalogShoppingSheet({
  creatorOffer,
  tagId,
  videoProductId,
  productId,
  title,
  imageUrl,
  thumbnail,
  catalogPrices,
  collectionId,
  creatorId,
  videoId,
  measurementSurface,
  onClose,
}: Props) {
  const [offers, setOffers] = useState<ProductPageOffer[]>(() => initialChoices(productId));
  const scope = useRef(commerceScope());
  const [liveByOfferId, setLiveByOfferId] = useState<Record<string, OfferPrice>>({});
  const [pricesLoading, setPricesLoading] = useState(false);
  const generation = useRef(0);
  const opening = useRef(false);
  const [openingOffer, setOpeningOffer] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const openShopping = useCallback(
    async (offerId: string | null, catalogId: string) => {
      const token = generation.current;
      if (scope.current !== commerceScope()) return;
      try {
        await openProductShopping(
          {
            catalogProductId: catalogId,
            creatorOffer, tagId, videoProductId,
            country: getCachedCommerceCountry()?.country,
            measurementSurface,
            offerId,
            collectionId,
            videoId,
            creatorId,
          },
          () => token === generation.current && scope.current === commerceScope(),
        );
      } catch {
        if (token === generation.current) Alert.alert('Error', FEED_SHOP_COPY.openError);
      }
    },
    [measurementSurface, collectionId, videoId, creatorId, creatorOffer, tagId, videoProductId],
  );

  useEffect(() => {
    opening.current = false;
    setOpeningOffer(false);
    const shopId = productId;
    if (!shopId || (creatorOffer && !collectionId)) {
      Alert.alert('Link unavailable', FEED_SHOP_COPY.noMerchants);
      onCloseRef.current();
      return;
    }

    const token = ++generation.current;
    setOffers(initialChoices(shopId));
    setLiveByOfferId({});
    setPricesLoading(false);

    void (async () => {
      try {
        if ((creatorOffer || (!videoId && !creatorId && collectionId)) && collectionId) {
          await openShopping(null, shopId);
          if (token === generation.current) onCloseRef.current();
          return;
        }
        const rows = await fetchProductOffers(shopId);
        if (token !== generation.current) return;
        scope.current = commerceScope();
        const shoppable = shoppableProductOffers(rows);
        const mode = feedShopPresentation(shoppable.length, Boolean(shoppable[0]?.variant));
        if (mode === 'direct') {
          await openShopping(shoppable[0]?.id ?? null, shopId);
          if (token === generation.current) onCloseRef.current();
          return;
        }
        if (mode === 'fallback') {
          if (rows.length) Alert.alert('Link unavailable', FEED_SHOP_COPY.noMerchants);
          else await openShopping(null, shopId);
          if (token === generation.current) onCloseRef.current();
          return;
        }
        setOffers(shoppable);
        if (!catalogPrices || !shoppable.some((offer) => offer.variant?.status !== 'unconfirmed')) return;
        setPricesLoading(true);
        try {
          const country = getCachedCommerceCountry()?.country;
          const live = await fetchLivePrices(shopId, {country});
          if (token !== generation.current || scope.current !== commerceScope() || live.country !== country) return;
          const map: Record<string, OfferPrice> = {};
          for (const row of live.results) map[row.offerId] = row;
          setLiveByOfferId(map);
        } catch {
          /* stored offer prices remain */
        } finally {
          if (token === generation.current) setPricesLoading(false);
        }
      } catch (error) {
        if (token !== generation.current) return;
        if (scope.current !== commerceScope() || (error instanceof ProductPageApiError && error.statusCode === 409)) {
          onCloseRef.current();
          return;
        }
        Alert.alert('Error', FEED_SHOP_COPY.openError);
        if (token === generation.current) onCloseRef.current();
      }
    })();

    return () => {
      generation.current++;
    };
  }, [productId, catalogPrices, openShopping, creatorOffer, collectionId,videoId,creatorId]);

  const displayOffers = useMemo(
    () => offers.map((offer) => mergeLiveOffer(offer, liveByOfferId[offer.id], pricesLoading)),
    [offers, liveByOfferId, pricesLoading],
  );

  const onOfferPress = useCallback(
    async (offerId: string) => {
      if (!productId || opening.current) return;
      opening.current = true;
      setOpeningOffer(true);
      const token = generation.current;
      await openShopping(offerId, productId);
      if (token === generation.current) onClose();
    },
    [productId, onClose, openShopping],
  );

  function dismiss() {
    generation.current++;
    onClose();
  }

  return (
    <ShoppingOptionsSheet
      title={title}
      imageUrl={imageUrl}
      thumbnail={thumbnail}
      offers={displayOffers}
      loading={!displayOffers.length}
      disabled={openingOffer}
      onOfferPress={onOfferPress}
      onClose={dismiss}
    />
  );
}
