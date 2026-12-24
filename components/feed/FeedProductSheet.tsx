import React, { useMemo } from 'react';
import { CatalogShoppingSheet } from '@/components/commerce/CatalogShoppingSheet';
import { mapFeedProductToCatalogViewModel } from '@/src/mappers/feedProductMapper';
import type { Product, Video } from '@/src/mocks/videos';

type Props = {
  thumbnail?: React.ReactNode;
  video: Video | null;
  product: Product | null;
  visible: boolean;
  onClose: () => void;
  measurementSurface?: 'product' | 'find';
  /** Find can reference a discovered product that is not a catalog product. */
  shoppingProductId?: string;
};

export function FeedProductSheet({
  thumbnail,
  video,
  product,
  visible,
  onClose,
  measurementSurface,
  shoppingProductId,
}: Props) {
  const thin = useMemo(() => (product ? mapFeedProductToCatalogViewModel(product) : null), [product]);
  if (!visible || !product) return null;
  const productId = shoppingProductId?.trim() || thin?.catalogProductId?.trim();
  return (
    <CatalogShoppingSheet
      key={product.collectionTagId ?? productId}
      tagId={product.collectionTagId}
      videoProductId={product.creatorOffer && !product.collectionTagId && video?.id && !video.id.startsWith('reel-session:') ? product.id : undefined}
      creatorOffer={product.creatorOffer && measurementSurface !== 'find'}
      productId={productId}
      title={thin?.title}
      imageUrl={thin?.heroImage}
      thumbnail={thumbnail}
      catalogPrices={!!product.catalog_product_id?.trim()}
      measurementSurface={measurementSurface}
      collectionId={video?.collection_id ?? product.sourceCollectionId}
      creatorId={video?.curator_id}
      videoId={video?.id?.startsWith('reel-session:') ? undefined : video?.id}
      onClose={onClose}
    />
  );
}
