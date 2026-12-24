import { PressFeedback } from '@/components/ui/PressFeedback';
import { ICON } from '@/src/theme/controls';
import { SPACING } from '@/src/theme/spacing';
import { MerchantGroup, MerchantOption } from '@/components/commerce/ShoppingOptionsSheet';
import { Ionicons } from '@expo/vector-icons';
import { METRICS, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { findApi } from '@/src/services/findApi';
import { useMeasuredOpen } from '@/src/analytics/hooks';
import { useRouter, type Href } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { PlaceSourceVideoModal } from '@/components/place/PlaceSourceVideoModal';
import { placeSourcePreview } from '@/src/ui/placeSourceVideo';
import type { PlaceSourceVideo } from '@/src/types/placeStash';

import { AiReviewSheet } from '@/components/commerce/AiReviewSheet';
import { ProductAiReviewCard } from '@/components/commerce/ProductAiReviewCard';
import { ProductCard } from '@/components/commerce/ProductCard';
import { PublicCollectionTile } from '@/components/collection/PublicCollectionTile';
import { ContentRail } from '@/components/ui/ContentRail';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { hydrateSearchProducts } from '@/src/mappers/searchProductHydration';
import { useProductBuyHandler } from '@/src/services/productActionOrchestration';
import { fetchLivePrices } from '@/src/services/offerPrices';
import { searchBlended } from '@/src/services/searchApi';
import { openProductShopping } from '@/src/services/shoppingClick';
import { getCommerceCountry } from '@/src/services/commerceCountry';
import { ProductDetailFrame } from './ProductDetailFrame';
import { ProductSourceCard } from './ProductSourceCard';
import { findDetailPath } from '@/src/ui/find';
import { typeStyle } from '@/src/theme/typography';
import { mergeLiveOffer, type OfferPrice } from '@/src/ui/offerPrice';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import type { CollectionViewModel } from '@/src/types/collection';
import type { ProductPageRelatedMedia, ProductPageView } from '@/src/types/productPage';
import { pickRelatedProducts } from '@/src/ui/collectionRelatedProducts';
import { collectionTilePressPath } from '@/src/ui/collectionLayout';
import { BAG_COPY } from '@/src/ui/contracts';
import {
  PRODUCT_PAGE_COPY,
  catalogViewFromProductPage,
  collectionViewFromRelatedMedia,
  featuredMediaFromPage,
  relatedMediaPosterUrl,
  featuredCollectionPath,
  productAiReviewFromPage,
  productPageBestPriceLabel,
  productPagePath,
  productPagePriceLabel,
  productPagePricesFromLabel,
  productPageSections,
  similarProductsQuery,
} from '@/src/ui/productPage';
import { railCardWidth } from '@/src/ui/rail';

type Props = {
  collectionId?: string | null;
  creatorOffer?: boolean;
  collectionTagId?: string;
  page: ProductPageView;
  openOffers?: boolean;
  capture?: React.ReactNode;
  photoSource?: React.ReactNode;
  photoRetry?: React.ReactNode;
  onCollapse?: (collapsed: boolean) => void;
  /** Public read adapter suppresses automatic search/pricing/review generation. */
  publicActions?: {
    onSave: () => void;
    onShop: (offerId?: string) => Promise<void>;
    saved?: boolean;
    canSave?: boolean;
  };
};

const GUTTER = SPACING.screenGutter;
const CREATOR_RAIL = { visible: 2.35, peek: 32, minWidth: 118, maxWidth: 172 };
const RELATED_RAIL = { visible: 2.4, peek: 20, minWidth: 118, maxWidth: 148 };

export function ProductPage({
  collectionId,
  creatorOffer,
  collectionTagId,
  page,
  publicActions,
  capture,
  photoSource,
  photoRetry,
  onCollapse,
  openOffers = false,
  measurementSurface = 'product',
}: Props & { measurementSurface?: 'product' | 'find' }) {
  const scrollRef = React.useRef<ScrollView>(null);
  const openedOffers = React.useRef(false);
  const positionOffers: React.ComponentProps<typeof View>['onLayout'] = (event) => {
    if (!openOffers || openedOffers.current) return;
    openedOffers.current = true;
    scrollRef.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - 8), animated: false });
  };

  useMeasuredOpen('product.opened', 'product', publicActions ? undefined : page.productId, {
    namespace: 'auto',
    surface: measurementSurface,
  });
  const router = useRouter();
  const { tokens } = useThemeMode();
  const { width: screenWidth } = useWindowDimensions();
  const onBuy = useProductBuyHandler();
  const product = useMemo(() => catalogViewFromProductPage(page), [page]);
  const sections = productPageSections(page);
  const priceLabel = productPagePriceLabel(page);
  // Catalogue shopping id when linked; otherwise discovered id for on-demand AI Review.
  const showAiBanner = Boolean(page.shoppingProductId ?? page.productId) && (!publicActions || Boolean(page.reviews));

  const relatedWidth = railCardWidth({
    screenWidth,
    gutter: GUTTER,
    gap: tokens.space.gridGap,
    visible: RELATED_RAIL.visible,
    peek: RELATED_RAIL.peek,
    minWidth: RELATED_RAIL.minWidth,
    maxWidth: RELATED_RAIL.maxWidth,
  });
  const creatorCardWidth = railCardWidth({
    screenWidth,
    gutter: GUTTER,
    gap: tokens.space.gridGap,
    ...CREATOR_RAIL,
  });

  const [similar, setSimilar] = useState<CatalogProductViewModel[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [playingSource, setPlayingSource] = useState<PlaceSourceVideo | null>(null);
  const [liveByOfferId, setLiveByOfferId] = useState<Record<string, OfferPrice>>({});
  const [pricesLoading, setPricesLoading] = useState(!publicActions && page.offers.length > 0);
  const [countryCtx, setCountryCtx] = useState<{
    country: string;
    profileCountry: string | null;
    locale: string | null;
  } | null>(null);
  const reviewResult = useMemo(() => productAiReviewFromPage(page), [page]);

  const featuredItems = useMemo(() => featuredMediaFromPage(page), [page]);

  const original = !publicActions && !photoSource && page.source ? featuredItems.find(item=>item.fromDiscovery) : undefined;
  const allFeaturedCollections = useMemo(
    () =>
      featuredItems.map((item) => ({
        media: item,
        collection: collectionViewFromRelatedMedia(item),
      })),
    [featuredItems],
  );
  const featuredCollections = allFeaturedCollections.filter(({ media }) => media !== original);

  const displayOffers = useMemo(
    () => page.offers.map((offer) => mergeLiveOffer(offer, liveByOfferId[offer.id], pricesLoading)),
    [page.offers, liveByOfferId, pricesLoading],
  );

  const optionCount = displayOffers.filter(offer => offer.action !== 'none').length;
  const buyingSummary = productPageBestPriceLabel(displayOffers) ?? productPagePricesFromLabel(displayOffers);
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  const [pendingOffer, setPendingOffer] = useState<string>();
  const opening = React.useRef(false);

  useEffect(() => {
    if (publicActions || !sections.similar) {
      setSimilar([]);
      return;
    }
    const query = similarProductsQuery(page);
    if (!query) {
      setSimilar([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await searchBlended({ q: query, presentation: 'typed', limit: 16 });
        const cards = res.lanes?.products ?? res.results.filter((row) => row.entityType === 'product');
        const hydrated = await hydrateSearchProducts(cards);
        if (cancelled) return;
        setSimilar(pickRelatedProducts(hydrated, new Set([page.productId, page.shoppingProductId ?? '']), 8));
      } catch {
        if (!cancelled) setSimilar([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page, sections.similar, publicActions]);

  useEffect(() => {
    if (
      publicActions || creatorOffer ||
      !page.offers.some((offer) => !offer.findAction && offer.variant?.status !== 'unconfirmed')
    ) {
      setPricesLoading(false);
      return;
    }
    let cancelled = false;
    setPricesLoading(true);
    void (async () => {
      try {
        const geo = await getCommerceCountry();
        if (cancelled) return;
        setCountryCtx(geo);
        const live = await fetchLivePrices(page.productId, {
          country: geo.country,
          profileCountry: geo.profileCountry,
          locale: geo.locale,
        });
        if (cancelled) return;
        const map: Record<string, OfferPrice> = {};
        for (const row of live.results) map[row.offerId] = row;
        setLiveByOfferId(map);
      } catch {
        if (!cancelled) setLiveByOfferId({});
      } finally {
        if (!cancelled) setPricesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page.productId, page.offers, publicActions, creatorOffer]);

  const onShop = async (offerId: string) => {
    if (publicActions) {
      await publicActions.onShop(offerId);
      return;
    }
    try {
      const find = page.offers.find((offer) => offer.id === offerId)?.findAction;
      if (find) {
        const { url } = await findApi.resolveListing(find.findId, find.productId, offerId, find.country);
        await Linking.openURL(url);
        return;
      }
      await openProductShopping({
        collectionId,
        measurementSurface,
        catalogProductId: page.shoppingProductId ?? page.productId,
        offerId,
        country: countryCtx?.country,
        profileCountry: countryCtx?.profileCountry,
        locale: countryCtx?.locale,
      });
    } catch {
      Alert.alert('Error', 'Could not open the product link.');
    }
  };

  const onFeaturedPress = (collection: CollectionViewModel, media: ProductPageRelatedMedia) => {
    const path = featuredCollectionPath(media, page.source);
    if (path) {
      router.push(
        collectionTilePressPath(collection.collectionId, {
          collections: allFeaturedCollections
            .filter((item) => Boolean(featuredCollectionPath(item.media, page.source)))
            .map((item) => item.collection),
        }) as Href,
      );
      return;
    }
    if (placeSourcePreview(media)) {
      setPlayingSource({ url: media.url, thumbnailUrl: media.thumbnailUrl });
    }
  };

  return (
    <ProductDetailFrame
        scrollRef={scrollRef}
        onCollapse={onCollapse}
        gutter={GUTTER}
        capture={publicActions ? null : capture}
        key={page.productId}
        page={page}
        save={
          publicActions && publicActions.canSave !== false ? (
            <Pressable
              onPress={publicActions.onSave}
              disabled={publicActions.saved}
              accessibilityRole="button"
              accessibilityState={{ disabled: publicActions.saved }}
              hitSlop={6}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: tokens.space.xs,
                backgroundColor: accent.tint,
                paddingHorizontal: tokens.space.sm,
                minHeight: 34,
                borderRadius: tokens.radius.pill,
              }}
            >
              {({ pressed }) => (
                <>
                  <PressFeedback pressed={pressed}>
                    <Ionicons
                      name={publicActions.saved ? 'bookmark' : 'bookmark-outline'}
                      size={ICON.compact}
                      color={accent.ink}
                    />
                  </PressFeedback>
                  <Text style={[typeStyle(tokens, 'tileTitle'), { color: accent.ink }]}>
                    {publicActions.saved ? 'Saved' : BAG_COPY.add}
                  </Text>
                </>
              )}
            </Pressable>
          ) : null
        }
        summary={<>
        {!publicActions && photoRetry}
        {page.detailsUpdating ? (
          <View style={styles.updatingRow}>
            <ActivityIndicator size="small" color={tokens.color.primary} />
            <Text style={typeStyle(tokens, 'tileMeta')}>{PRODUCT_PAGE_COPY.detailsUpdating}</Text>
          </View>
        ) : null}
        {priceLabel && !sections.offers ? (
          <Text style={typeStyle(tokens, 'tilePrice')}>{priceLabel}</Text>
        ) : null}
        </>}
    >

      {creatorOffer ? (
        <View style={{gap:tokens.space.sm}}>
          <Text style={typeStyle(tokens,'bodyMuted')}>The creator may earn a commission from this link.</Text>
          <Pressable accessibilityRole="link" disabled={!!pendingOffer}
            style={{minHeight:44,justifyContent:'center'}}
            onPress={async () => {
              if (opening.current) return;
              opening.current=true;
              setPendingOffer('creator');
              try {
                await openProductShopping({catalogProductId:page.productId,collectionId,
                  creatorOffer:true,tagId:collectionTagId});
              } catch {
                Alert.alert('Link unavailable','This creator link is no longer available. Please try again later.');
              } finally {
                opening.current=false;
                setPendingOffer(undefined);
              }
            }}>
            <Text style={[typeStyle(tokens,'link'),{color:accent.ink}]}>{pendingOffer?'Opening…':PRODUCT_PAGE_COPY.buy}</Text>
          </Pressable>
        </View>
      ) : sections.offers || publicActions || openOffers || page.discovery ? (
        <View onLayout={positionOffers} style={{ gap: tokens.space.headingGap }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: tokens.space.xs,
            }}
          >
            <Text
              accessibilityRole="header"
              style={typeStyle(tokens, 'sectionTitle')}
            >
              {PRODUCT_PAGE_COPY.offers}
            </Text>
            {optionCount > 0 ? (
              <Text style={typeStyle(tokens, 'caption')}>
                {optionCount} {optionCount === 1 ? 'option' : 'options'}
              </Text>
            ) : null}
          </View>
          {buyingSummary && displayOffers.length > 1 ? (
            <Text style={typeStyle(tokens, 'bodyMuted')}>{buyingSummary}</Text>
          ) : null}
          {displayOffers.length > 0 ? (
            <MerchantGroup>
              {displayOffers.map(offer => (
                  <MerchantOption key={offer.id}
                    grouped
                    offer={offer}
                    pending={pendingOffer === offer.id}
                    disabled={!!pendingOffer}
                    onPress={async () => {
                      if (opening.current || offer.action === 'none') return;
                      opening.current = true;
                      setPendingOffer(offer.id);
                      try {
                        await onShop(offer.id);
                      } finally {
                        opening.current = false;
                        setPendingOffer(undefined);
                      }
                    }}
                  />
              ))}
            </MerchantGroup>
          ) : null}
          {!sections.offers && !page.discovery ? (
            <Text style={typeStyle(tokens, 'bodyMuted')}>No buying options available for this product.</Text>
          ) : null}
          {page.discovery && (publicActions || !page.offers.length) ? (
            <Pressable
              accessibilityRole="link"
              style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm, minHeight: 44 }}
              onPress={() => {
                void (
                  publicActions
                    ? publicActions.onShop()
                    : openProductShopping({ catalogProductId: page.productId, collectionId })
                ).catch(() => Alert.alert('Shopping options unavailable', 'Please try again.'));
              }}
            >
              <Ionicons name="search-outline" size={ICON.inline} color={accent.ink} />
              <Text style={[typeStyle(tokens, 'link'), { color: accent.ink, flexShrink: 1 }]}>
                {page.discovery.label}
              </Text>
              <Ionicons name="arrow-forward" size={ICON.compact} color={accent.ink} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {!publicActions && (photoSource || (original && (
        <ProductSourceCard
          title={original.title || original.label}
          label={original.kind === 'short' ? 'YouTube' : original.kind === 'reel' ? 'Instagram' : 'Web'}
          thumbnail={relatedMediaPosterUrl(original)}
          onPress={featuredCollectionPath(original, page.source) || placeSourcePreview(original)
            ? () => onFeaturedPress(collectionViewFromRelatedMedia(original), original)
            : page.source?.userImportId ? () => router.push(findDetailPath(page.source!.userImportId!) as Href) : undefined}
        />
      )))}
      {/* 3. AI review — catalogue or discovered (on-demand) */}
      {showAiBanner ? (
        <ProductAiReviewCard
          product={product}
          variant="standalone"
          preloaded={reviewResult}
          loadOnMount={false}
          onOpen={() => setReviewOpen(true)}
        />
      ) : null}

      {/* 4. Featured — discovery + related collections */}
      {sections.featured && featuredCollections.length ? (
        <View style={{ gap: tokens.space.headingGap }}>
          <Text style={typeStyle(tokens, 'sectionTitle')}>{PRODUCT_PAGE_COPY.relatedMedia}</Text>
          <ContentRail
            gutter={GUTTER}
            itemPitch={creatorCardWidth + tokens.space.gridGap}
            itemGap={tokens.space.gridGap}
          >
            {featuredCollections.map(({ media, collection }) => (
              <View
                key={media.id}
                style={{
                  width: creatorCardWidth,
                  gap: tokens.space.xxs,
                }}
              >
                {media.fromDiscovery ? (
                  <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1}>
                    {PRODUCT_PAGE_COPY.discoveryTag}
                  </Text>
                ) : (
                  <View style={{ height: tokens.lineHeight.metadata }} />
                )}
                <PublicCollectionTile
                  collection={collection}
                  onPress={(next) => onFeaturedPress(next, media)}
                />
              </View>
            ))}
          </ContentRail>
        </View>
      ) : null}

      {/* 5. Related products */}
      {similar.length > 0 ? (
        <View style={{ gap: tokens.space.headingGap }}>
          <Text style={typeStyle(tokens, 'sectionTitle')}>{PRODUCT_PAGE_COPY.similar}</Text>
          <ContentRail gutter={GUTTER} itemPitch={relatedWidth + tokens.space.gridGap} itemGap={tokens.space.gridGap}>
            {similar.map(item => (
              <View
                key={item.id}
                style={{
                  width: relatedWidth,
                }}
              >
                <ProductCard
                  product={item}
                  variant="related"
                  onBuy={item.catalogProductId ? onBuy : undefined}
                  showIndexPrice
                  onPress={(next) => {
                    const id = next.catalogProductId ?? next.id;
                    if (id) router.push(productPagePath(id) as Href);
                  }}
                />
              </View>
            ))}
          </ContentRail>
        </View>
      ) : null}

      {!publicActions || reviewResult ? (
        <AiReviewSheet
          visible={reviewOpen}
          product={product}
          onClose={() => setReviewOpen(false)}
          preloaded={reviewResult}
          hideInternalStatus
        />
      ) : null}
      {playingSource ? (
        <PlaceSourceVideoModal
          key={playingSource.url}
          source={playingSource}
          onClose={() => setPlayingSource(null)}
        />
      ) : null}
    </ProductDetailFrame>
  );
}

const styles = StyleSheet.create({
  updatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: METRICS.space.xs,
    marginTop: METRICS.space.hair,
  },
});
