import { EmptyState } from '@/components/status/EmptyState';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from '@react-navigation/native';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Animated,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { CatalogShoppingSheet } from '@/components/commerce/CatalogShoppingSheet';
import { loadCollectionPreviews } from '@/src/ui/collectionOffers';
import type { ProductPageOffer } from '@/src/types/productPage';
import { useCommerceCountry } from '@/contexts/CommerceCountryContext';
import { useAuth } from '@/contexts/AuthContext';
import { ProductCard } from '@/components/commerce';
import { PublicCollectionTile } from '@/components/collection/PublicCollectionTile';
import { ExpandableText } from '@/components/ui/ExpandableText';
import { ContentRail } from '@/components/ui/ContentRail';
import { ListRowGroup, type ListRowSpec } from '@/components/ui/ListRowGroup';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { listCreatorCollections } from '@/src/services/collectionApi';
import { loadCollectionRelatedProducts } from '@/src/services/collectionRelatedProducts';
import { useProductAddToCartHandler, useProductBuyHandler } from '@/src/services/productActionOrchestration';
import { fetchProductOffers } from '@/src/services/productPageApi';
import { openProductShopping } from '@/src/services/shoppingClick';
import { FIND_HEADER, softCanvasGradient } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import type { CollectionViewModel } from '@/src/types/collection';
import type { CollectionDetailViewModel } from '@/src/types/collectionDetail';
import {
  CREATOR_MORE_COLLECTIONS_PREVIEW,
  filterCreatorCollectionsPreview,
  shouldShowCreatorCollectionsViewAll,
} from '@/src/ui/collectionCreatorMore';
import {
  collectionMediaReference,
  collectionTilePressPath,
  COLLECTION_SCROLL_HORIZONTAL_PADDING,
} from '@/src/ui/collectionLayout';
import { COLLECTION_PRODUCT_COPY } from '@/src/ui/collectionProductActions';
import {
  COLLECTION_SECTION_COPY,
  collectionMerchantPreviewsFromOffers,
  collectionMerchantPreviewsFromProduct,
  productsSectionTitle,
  type CollectionMerchantPreview,
} from '@/src/ui/collectionSections';
import { productPagePath, productPagePriceLabel, relatedMediaPosterUrl } from '@/src/ui/productPage';
import { railCardWidth } from '@/src/ui/rail';

import { CollectionCuratorCredit } from './CollectionCuratorCredit';
import { CollectionBanner } from './CollectionBanner';
import { CollectionHero } from './CollectionHero';
import { CollectionMediaReference } from './CollectionMediaReference';
import { CollectionPageHeader } from './CollectionPageHeader';

type Props = {
  collection: CollectionDetailViewModel;
  /** @deprecated Colors come from ThemeMode tokens. */
  isLight?: boolean;
  isSaved?: boolean;
  savePending?: boolean;
  onSavePress?: () => void;
  onSharePress?: () => void;
  isFollowing?: boolean;
  followPending?: boolean;
  isSelf?: boolean;
  onFollowPress?: () => void;
};

const RELATED_RAIL = { visible: 2, peek: 56, minWidth: 140, maxWidth: 200 };
const CREATOR_RAIL = { visible: 2.4, peek: 36, minWidth: 120, maxWidth: 148 };

/**
 * Collection: curated editorial page.
 * Title → media → curator credit → products → related → more from creator → explore.
 */
export function CollectionScreen({
  collection,
  isSaved = false,
  savePending = false,
  onSavePress,
  onSharePress,
  isFollowing,
  followPending = false,
  isSelf = false,
  onFollowPress,
}: Props) {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const tabBarHeight = React.useContext(BottomTabBarHeightContext) ?? 0;
  const { width: screenWidth } = useWindowDimensions();
  const onAddToCart = useProductAddToCartHandler();
  const onBuy = useProductBuyHandler();
  const [relatedProducts, setRelatedProducts] = useState<CatalogProductViewModel[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [creatorCollections, setCreatorCollections] = useState<CollectionViewModel[]>([]);
  const [creatorCollectionsNextCursor, setCreatorCollectionsNextCursor] = useState<string | null>(null);
  const [creatorCollectionsLoading, setCreatorCollectionsLoading] = useState(false);
  const [offersByProduct, setOffersByProduct] = useState<Record<string, ProductPageOffer[]>>({});
  const [shopping, setShopping] = useState<CatalogProductViewModel | null>(null);

  const gutter = COLLECTION_SCROLL_HORIZONTAL_PADDING;
  const railGap = tokens.space.gridGap;
  const media = useMemo(() => collectionMediaReference(collection), [collection]);
  const products = collection.products;
  const studio = collection.studio;
  const compactProducts = products.length > 1 || studio;
  const { user } = useAuth();
  const { snapshot } = useCommerceCountry();

  const relatedCardWidth = railCardWidth({
    screenWidth,
    gutter,
    gap: railGap,
    ...RELATED_RAIL,
  });
  const creatorCardWidth = railCardWidth({
    screenWidth,
    gutter,
    gap: railGap,
    ...CREATOR_RAIL,
  });

  const openProduct = useCallback(
    (product: CatalogProductViewModel) => {
      const id = (product.catalogProductId ?? product.id).trim();
      if (!id) return;
      router.push(productPagePath(id) as Href);
    },
    [router],
  );

  const onMerchantPress = useCallback(
    async (merchant: CollectionMerchantPreview, product: CatalogProductViewModel) => {
      const catalogProductId = product.catalogProductId?.trim();
      if (!catalogProductId) {
        openProduct(product);
        return;
      }
      try {
        await openProductShopping({
          catalogProductId,
          country: snapshot?.country,
          offerId: merchant.id.startsWith('merchant-') ? null : merchant.id,
          collectionId: collection.collectionId,
          creatorId: collection.creator.id,
        });
      } catch {
        openProduct(product);
      }
    },
    [collection.collectionId, collection.creator.id, openProduct, snapshot?.country],
  );

  const creatorHandle = collection.creator.username?.trim() || null;

  const openCreator = useCallback(() => {
    if (creatorHandle) {
      router.push(`/creator/${encodeURIComponent(creatorHandle)}`);
    }
  }, [creatorHandle, router]);

  useEffect(() => {
    let cancelled = false;
    setRelatedLoading(true);
    void loadCollectionRelatedProducts(collection)
      .then((rows) => {
        if (!cancelled) setRelatedProducts(rows);
      })
      .finally(() => {
        if (!cancelled) setRelatedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [collection]);

  useEffect(() => {
    let cancelled = false;
    setOffersByProduct({});
    if (studio) return;
    const ids = products.flatMap(product => product.catalogProductId?.trim() || []);
    void loadCollectionPreviews(ids, fetchProductOffers, (id, offers) => {
      setOffersByProduct(previous => ({ ...previous, [id]: offers }));
    }, () => cancelled);
    return () => { cancelled = true; };
  }, [products, user?.id, snapshot?.country, studio]);

  useEffect(() => {
    const creatorId = collection.creator.id?.trim();
    if (!creatorId) {
      setCreatorCollections([]);
      setCreatorCollectionsNextCursor(null);
      return;
    }
    let cancelled = false;
    setCreatorCollectionsLoading(true);
    void listCreatorCollections(creatorId, { limit: CREATOR_MORE_COLLECTIONS_PREVIEW + 1 })
      .then((page) => {
        if (cancelled) return;
        setCreatorCollections(page.collections);
        setCreatorCollectionsNextCursor(page.nextCursor);
      })
      .catch(() => {
        if (!cancelled) {
          setCreatorCollections([]);
          setCreatorCollectionsNextCursor(null);
        }
      })
      .finally(() => {
        if (!cancelled) setCreatorCollectionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [collection.creator.id, collection.collectionId]);

  const moreFromCreator = useMemo(
    () =>
      filterCreatorCollectionsPreview(
        creatorCollections,
        collection.collectionId,
        CREATOR_MORE_COLLECTIONS_PREVIEW,
      ),
    [collection.collectionId, creatorCollections],
  );

  const showCreatorViewAll = useMemo(() => {
    const others = creatorCollections.filter(
      (c) => c.collectionId !== collection.collectionId,
    );
    return shouldShowCreatorCollectionsViewAll({
      totalOthers: others.length,
      previewLimit: CREATOR_MORE_COLLECTIONS_PREVIEW,
      hasNextCursor: Boolean(creatorCollectionsNextCursor),
      creatorUsername: collection.creator.username,
    });
  }, [
    collection.collectionId,
    collection.creator.username,
    creatorCollections,
    creatorCollectionsNextCursor,
  ]);

  const onPressCreatorCollection = useCallback(
    (item: CollectionViewModel) => {
      router.push(collectionTilePressPath(item.collectionId,{collections:creatorCollections,source:{kind:'creator',creatorId:collection.creator.id},nextCursor:creatorCollectionsNextCursor}) as never);
    },
    [router, creatorCollections, creatorCollectionsNextCursor, collection.creator.id],
  );

  const exploreRows = useMemo<ListRowSpec[]>(() => {
    const rows: ListRowSpec[] = [];
    if (creatorHandle) {
      rows.push({
        id: 'creator',
        icon: 'albums-outline',
        title: COLLECTION_SECTION_COPY.shopMoreCollections,
        subtitle: COLLECTION_SECTION_COPY.shopMoreCollectionsHint,
        onPress: openCreator,
      });
    }
    if (onSavePress) {
      rows.push({
        id: 'save',
        icon: isSaved ? 'bookmark' : 'bookmark-outline',
        title: isSaved
          ? COLLECTION_SECTION_COPY.savedCollection
          : COLLECTION_SECTION_COPY.saveCollection,
        subtitle: isSaved
          ? COLLECTION_SECTION_COPY.savedCollectionHint
          : COLLECTION_SECTION_COPY.saveCollectionHint,
        onPress: onSavePress,
        disabled: savePending,
      });
    }
    return rows;
  }, [creatorHandle, isSaved, onSavePress, openCreator, savePending]);

  const isFocused = useIsFocused();
  const scrollY = React.useRef(new Animated.Value(0)).current;
  const [heroHeight, setHeroHeight] = useState(0);
  const trackScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    { useNativeDriver: true },
  ), [scrollY]);
  useEffect(() => {
    if (!isFocused) setShopping(null);
  }, [isFocused]);
  const sectionGap = { gap: tokens.space.headingGap };
  const caption = collection.caption?.trim();
  const mutedStyle = typeStyle(tokens, 'bodyMuted');

  return (
    <View style={styles.root}>
      <LinearGradient colors={[...softCanvasGradient(tokens)]} style={StyleSheet.absoluteFill} />
      <CollectionPageHeader
        title="Shop"
        summary={{
          scrollY,
          heroHeight,
          title: collection.title?.trim() || media?.title?.trim() || 'Collection',
          poster: media && relatedMediaPosterUrl({
            url: media.sourceUrl || media.embedUrl || '',
            thumbnailUrl: media.posterUrl,
          }),
          creator: creatorHandle,
          count: products.length,
          views: collection.counters.views,
        }}
        isSaved={isSaved}
        savePending={savePending}
        onSavePress={onSavePress}
        onSharePress={onSharePress}
      />
      <Animated.ScrollView
        onScroll={trackScroll}
        scrollEventThrottle={16}
        contentContainerStyle={[
          styles.scroll,
          {
            paddingHorizontal: gutter,
            paddingBottom: tabBarHeight + tokens.space.xl,
            gap: tokens.space.sectionGap,
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <CollectionBanner>
          <View
            onLayout={({ nativeEvent }) => setHeroHeight(nativeEvent.layout.height)}
            style={{flexDirection:'row', alignItems:'center', gap:tokens.space.md}}
          >
            {media ? (
              <CollectionMediaReference media={media} collection={collection} isActive={isFocused} />
            ) : null}
            <CollectionHero collection={collection} media={media} />
          </View>
          {caption && caption !== collection.title?.trim() ? (
            <ExpandableText text={caption} collapsedLines={2} style={[mutedStyle, {color: FIND_HEADER.muted}]} toggleColor={FIND_HEADER.accent}
              expandLabel={COLLECTION_SECTION_COPY.showMore} collapseLabel={COLLECTION_SECTION_COPY.showLess} />
          ) : null}
          <CollectionCuratorCredit
            collection={collection}
            onCreatorPress={creatorHandle ? openCreator : undefined}
            isFollowing={isFollowing}
            followPending={followPending}
            onFollowPress={!isSelf && onFollowPress ? onFollowPress : undefined}
          />
        </CollectionBanner>

        <View style={sectionGap}>
          <SectionHeader titleRole="chromeTitle" title={productsSectionTitle(products.length)} />
          {studio && <Text style={mutedStyle}>The creator may earn a commission from these links.</Text>}
          {products.length === 0 ? (
            <EmptyState icon="bag-outline" title="No products in this collection yet" />
          ) : (
            <View style={{ gap: tokens.space.listGap }}>
              {products.map((product) => {
                const key = (product.catalogProductId ?? product.id).trim();
                const offers = offersByProduct[key] ?? [];
                const priced = offers.filter(offer => offer.action !== 'none' && offer.price?.trim() &&
                  (!offer.variant || offer.variant.status === 'matching'));
                const previews = offers.length
                  ? collectionMerchantPreviewsFromOffers(offers)
                  : collectionMerchantPreviewsFromProduct(product);
                return (
                  <ProductCard
                    key={product.collectionTagId ?? product.id}
                    product={product}
                    variant="collection"
                    measurementCollectionId={collection.collectionId}
                    onPress={studio ? setShopping : openProduct}
                    onAddToCart={product.catalogProductId ? product => onAddToCart(product, collection.collectionId) : undefined}
                    compactCollection={compactProducts}
                    collectionOfferPrice={compactProducts && priced.length === 1 ? productPagePriceLabel(priced[0]) : null}
                    onBuy={compactProducts ? setShopping : undefined}
                    merchantPreviews={previews}
                    onMerchantPress={onMerchantPress}
                  />
                );
              })}
            </View>
          )}
        </View>

        {relatedLoading || relatedProducts.length > 0 ? (
          <View style={sectionGap}>
            <SectionHeader titleRole="chromeTitle" title={COLLECTION_PRODUCT_COPY.relatedProducts} />
            {relatedLoading && relatedProducts.length === 0 ? (
              <Text style={mutedStyle}>Loading related products…</Text>
            ) : (
              <ContentRail
                gutter={gutter}
                itemPitch={relatedCardWidth + railGap}
                pageCount={relatedProducts.length}
                accessibilityLabel={COLLECTION_PRODUCT_COPY.relatedProducts}
              >
                {relatedProducts.map((product, index) => (
                  <View
                    key={`related-${product.id}`}
                    style={{
                      width: relatedCardWidth,
                      marginRight: index === relatedProducts.length - 1 ? 0 : railGap,
                    }}
                  >
                    <ProductCard
                      product={product}
                      variant="related"
                      onBuy={product.catalogProductId ? onBuy : undefined}
                      onPress={openProduct}
                      onAddToCart={product.catalogProductId ? onAddToCart : undefined}
                    />
                  </View>
                ))}
              </ContentRail>
            )}
          </View>
        ) : null}

        {creatorCollectionsLoading || moreFromCreator.length > 0 ? (
          <View style={sectionGap}>
            <SectionHeader
              titleRole="chromeTitle"
              title={COLLECTION_PRODUCT_COPY.moreFromCreator}
              actionLabel={showCreatorViewAll ? COLLECTION_PRODUCT_COPY.viewAll : undefined}
              onActionPress={showCreatorViewAll ? openCreator : undefined}
              actionAccessibilityLabel={`${COLLECTION_PRODUCT_COPY.viewAll} ${COLLECTION_PRODUCT_COPY.moreFromCreator}`}
            />
            {creatorCollectionsLoading && moreFromCreator.length === 0 ? (
              <Text style={mutedStyle}>Loading collections…</Text>
            ) : (
              <ContentRail
                gutter={gutter}
                itemPitch={creatorCardWidth + railGap}
                accessibilityLabel={COLLECTION_PRODUCT_COPY.moreFromCreator}
              >
                {moreFromCreator.map((item, index) => (
                  <View
                    key={item.collectionId}
                    style={{
                      width: creatorCardWidth,
                      marginRight: index === moreFromCreator.length - 1 ? 0 : railGap,
                    }}
                  >
                    <PublicCollectionTile
                      collection={item}
                      onPress={onPressCreatorCollection}
                    />
                  </View>
                ))}
              </ContentRail>
            )}
          </View>
        ) : null}

        {exploreRows.length > 0 ? (
          <View style={sectionGap}>
            <SectionHeader titleRole="chromeTitle" title={COLLECTION_SECTION_COPY.exploreMore} />
            <ListRowGroup rows={exploreRows} />
          </View>
        ) : null}
      </Animated.ScrollView>
      {isFocused && (compactProducts) && shopping?.catalogProductId && products.includes(shopping) && (
        <CatalogShoppingSheet
          creatorOffer={studio}
          tagId={shopping.collectionTagId}
          key={shopping.collectionTagId ?? shopping.catalogProductId}
          productId={shopping.catalogProductId.trim()}
          title={shopping.title}
          imageUrl={shopping.heroImage || shopping.galleryImages[0]}
          collectionId={collection.collectionId}
          creatorId={collection.creator.id}
          catalogPrices
          onClose={() => setShopping(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: {
    flexGrow: 1,
  },
});
