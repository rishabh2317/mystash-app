import { MerchantBadges } from '@/components/commerce/MerchantBadges';
import {findApi} from '@/src/services/findApi';
import { useMeasuredOpen } from '@/src/analytics/hooks';
import { useRouter, type Href } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { PlaceSourceVideoModal } from '@/components/place/PlaceSourceVideoModal';
import { placeSourcePreview } from '@/src/ui/placeSourceVideo';
import type { PlaceSourceVideo } from '@/src/types/placeStash';

import { AiReviewSheet } from '@/components/commerce/AiReviewSheet';
import { ProductAiReviewCard } from '@/components/commerce/ProductAiReviewCard';
import { ProductCard } from '@/components/commerce/ProductCard';
import { ProductHeroImage } from '@/components/commerce/ProductHeroImage';
import { PublicCollectionTile } from '@/components/collection/PublicCollectionTile';
import { ContentRail } from '@/components/ui/ContentRail';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { hydrateSearchProducts } from '@/src/mappers/searchProductHydration';
import { useProductBuyHandler } from '@/src/services/productActionOrchestration';
import { fetchLivePrices } from '@/src/services/livePricesApi';
import { searchBlended } from '@/src/services/searchApi';
import { openProductShopping } from '@/src/services/shoppingClick';
import { getCommerceCountry } from '@/src/services/commerceCountry';
import { outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { LivePriceResult } from '@/src/types/livePrices';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import type { CollectionViewModel } from '@/src/types/collection';
import type { ProductPageOffer, ProductPageRelatedMedia, ProductPageView } from '@/src/types/productPage';
import { pickRelatedProducts } from '@/src/ui/collectionRelatedProducts';
import { collectionTilePressPath } from '@/src/ui/collectionLayout';
import { BAG_COPY } from '@/src/ui/contracts';
import {
  PRODUCT_PAGE_COPY,
  catalogViewFromProductPage,
  collectionViewFromRelatedMedia,
  featuredMediaFromPage,
  featuredCollectionPath,
  productAiReviewFromPage,
  productPageAvailabilityLabel,
  productPageBestPriceLabel,
  productPageBuyingFreshnessLine,
  productPageOfferCta,
  productPagePath,
  productPagePriceFreshnessLabel,
  productPagePriceLabel,
  productPagePricesFromLabel,
  productPageSections,
  similarProductsQuery,
} from '@/src/ui/productPage';
import { comparePath } from '@/src/ui/productCompare';
import { railCardWidth } from '@/src/ui/rail';


type Props = {
  page: ProductPageView;
  /** Public read adapter suppresses automatic search/pricing/review generation. */
  publicActions?: { onSave: () => void; onShop: (offerId?: string) => Promise<void>; saved?: boolean; canSave?:boolean };
};

type OfferDisplay = ProductPageOffer & {
  freshness: 'loading' | 'live' | 'stale' | 'stored';
  merchantUrl?: string | null;
};

const IDENTITY_IMAGE = 128;
const GUTTER = 16;
const CREATOR_RAIL = { visible: 2.35, peek: 32, minWidth: 118, maxWidth: 172 };
const RELATED_RAIL = { visible: 2.4, peek: 20, minWidth: 118, maxWidth: 148 };

function mergeLiveOffer(
  base: ProductPageOffer,
  live: LivePriceResult | undefined,
  loading: boolean,
): OfferDisplay {
  if (base.variant?.status === 'unconfirmed') return { ...base, freshness: 'stored' };
  if (loading && !live) {
    return { ...base, freshness: 'loading' };
  }
  if (!live) {
    return { ...base, freshness: 'stored' };
  }
  if (live.source === 'live' && live.status === 'success' && live.price) {
    return {
      ...base,
      price: live.price,
      currency: live.currency ?? base.currency,
      availability: live.availability ?? base.availability,
      merchant: live.merchantName ?? base.merchant,
      freshness: 'live',
      merchantUrl: live.merchantUrl,
    };
  }
  return {
    ...base,
    price: live.price ?? base.price,
    currency: live.currency ?? base.currency,
    availability: live.availability ?? base.availability,
    merchant: live.merchantName ?? base.merchant,
    freshness: 'stale',
    merchantUrl: live.merchantUrl,
  };
}

export function ProductPage({ page,publicActions,measurementSurface='product' }: Props&{measurementSurface?:'product'|'find'}) {
  useMeasuredOpen('product.opened','product',publicActions?undefined:page.productId,{namespace:'auto',surface:measurementSurface});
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
    gap: tokens.space.sm,
    visible: RELATED_RAIL.visible,
    peek: RELATED_RAIL.peek,
    minWidth: RELATED_RAIL.minWidth,
    maxWidth: RELATED_RAIL.maxWidth,
  });
  const creatorCardWidth = railCardWidth({
    screenWidth,
    gutter: GUTTER,
    gap: tokens.space.sm,
    ...CREATOR_RAIL,
  });

  const [similar, setSimilar] = useState<CatalogProductViewModel[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [playingSource, setPlayingSource] = useState<PlaceSourceVideo | null>(null);
  const [liveByOfferId, setLiveByOfferId] = useState<Record<string, LivePriceResult>>({});
  const [pricesLoading, setPricesLoading] = useState(!publicActions && page.offers.length > 0);
  const [countryCtx, setCountryCtx] = useState<{
    country: string;
    profileCountry: string | null;
    locale: string | null;
  } | null>(null);
  const reviewResult = useMemo(() => productAiReviewFromPage(page), [page]);

  const featuredItems = useMemo(() => featuredMediaFromPage(page), [page]);

  const featuredCollections = useMemo(
    () =>
      featuredItems.map((item) => ({
        media: item,
        collection: collectionViewFromRelatedMedia(item),
      })),
    [featuredItems],
  );

  const displayOffers = useMemo(
    () => page.offers.map((offer) => mergeLiveOffer(offer, liveByOfferId[offer.id], pricesLoading)),
    [page.offers, liveByOfferId, pricesLoading],
  );

  const buyingSummary =
    productPageBestPriceLabel(displayOffers) ?? productPagePricesFromLabel(displayOffers);
  const buyingFreshness = productPageBuyingFreshnessLine(displayOffers.map((o) => o.freshness));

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
        setSimilar(
          pickRelatedProducts(hydrated, new Set([page.productId, page.shoppingProductId ?? '']), 8),
        );
      } catch {
        if (!cancelled) setSimilar([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page, sections.similar, publicActions]);

  useEffect(() => {
    if (publicActions || !page.offers.some(offer => !offer.findAction && offer.variant?.status !== 'unconfirmed')) {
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
        const map: Record<string, LivePriceResult> = {};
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
  }, [page.productId, page.offers, publicActions]);

  const onShop = async (offerId: string) => {
    if (publicActions) { await publicActions.onShop(offerId); return; }
    try {
      const find=page.offers.find(offer=>offer.id===offerId)?.findAction;
      if(find) {
        const {url}=await findApi.resolveListing(find.findId,find.productId,offerId,find.country);
        await Linking.openURL(url);
        return;
      }
      await openProductShopping({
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

  const onFeaturedPress = (
    collection: CollectionViewModel,
    media: ProductPageRelatedMedia,
  ) => {
    const path = featuredCollectionPath(media, page.source);
    if (path) {
      router.push(collectionTilePressPath(collection.collectionId, {
        collections: featuredCollections.filter(item => Boolean(featuredCollectionPath(item.media, page.source))).map(item => item.collection),
      }) as Href);
      return;
    }
    if (placeSourcePreview(media)) {
      setPlayingSource({ url: media.url, thumbnailUrl: media.thumbnailUrl });
    }
  };

  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: GUTTER,
        paddingTop: tokens.space.md,
        paddingBottom: tokens.space.xxl,
        gap: tokens.space.xl,
      }}
      showsVerticalScrollIndicator={false}
    >
      {/* 1. Compact product identity */}
      <View style={[styles.identity, { gap: tokens.space.md }]}>
        <View
          style={[
            styles.identityImageWrap,
            {
              padding: 4,
              borderRadius: tokens.radius.lg,
              ...outlineCardChrome(tokens),
            },
          ]}
        >
          <ProductHeroImage
            allowPlaceholder={!publicActions}
            productId={page.productId}
            uri={page.heroImage ?? page.galleryImages[0] ?? null}
            alt={page.title}
            style={[
              styles.identityImage,
              {
                width: IDENTITY_IMAGE,
                height: IDENTITY_IMAGE,
                borderRadius: tokens.radius.md,
                backgroundColor: tokens.color.surfaceSubtle,
              },
            ]}
          />
        </View>
        <View style={[styles.identityCopy, { gap: tokens.space.xxs }]}>
          {page.brand ? <Text style={typeStyle(tokens, 'identityBrand')}>{page.brand}</Text> : null}
          <Text style={typeStyle(tokens, 'identityTitle')} numberOfLines={3}>
            {page.title}
          </Text>
          {page.category?.trim() ? (
            <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1}>
              {page.category.trim()}
            </Text>
          ) : null}
          {page.description?.trim() ? (
            <Text style={typeStyle(tokens, 'bodyMuted')} numberOfLines={2}>
              {page.description.trim()}
            </Text>
          ) : null}
          {page.detailsUpdating ? (
            <View style={styles.updatingRow}>
              <ActivityIndicator size="small" color={tokens.color.primary} />
              <Text style={typeStyle(tokens, 'tileMeta')}>{PRODUCT_PAGE_COPY.detailsUpdating}</Text>
            </View>
          ) : null}
          {priceLabel && !sections.offers ? (
            <Text style={typeStyle(tokens, 'tilePrice')}>{priceLabel}</Text>
          ) : null}
          {publicActions && publicActions.canSave !== false ? (
            <Pressable
              onPress={publicActions.onSave}
              accessibilityRole="button"
              accessibilityLabel={publicActions?.saved ? 'Saved' : BAG_COPY.add}
              style={{ marginTop: tokens.space.xs }}
            >
              <Text style={typeStyle(tokens, 'link')}>{publicActions?.saved ? 'Saved' : BAG_COPY.add}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {publicActions && page.galleryImages.length>1 ? <ContentRail gutter={GUTTER} itemPitch={144}>
        {page.galleryImages.map((uri,index)=><ProductHeroImage key={`${uri}:${index}`} allowPlaceholder={false} productId={`${page.productId}:${index}`} uri={uri} alt={`${page.title}, image ${index+1}`} style={{width:128,height:128,borderRadius:tokens.radius.md}} />)}
      </ContentRail> : null}
      {/* 2. Buying options */}
      {sections.offers ? (
        <View style={{ gap: tokens.space.sm }}>
          <Text style={typeStyle(tokens, 'sectionTitle')}>{PRODUCT_PAGE_COPY.offers}</Text>
          <MerchantBadges sources={page.offers.filter(offer => offer.action !== 'none').map(offer => offer.merchantDomain ?? offer.merchant)} />
          {buyingSummary ? <Text style={typeStyle(tokens, 'bodyMuted')}>{buyingSummary}</Text> : null}
          {buyingFreshness ? <Text style={typeStyle(tokens, 'tileMeta')}>{buyingFreshness}</Text> : null}

          <View style={{ marginTop: tokens.space.xs }}>
            {displayOffers.map((offer, index) => {
              const cta = productPageOfferCta(offer);
              const availability = productPageAvailabilityLabel(offer);
              const freshness =
                offer.freshness === 'loading'
                  ? productPagePriceFreshnessLabel(offer.freshness)
                  : null;
              const offerPrice = productPagePriceLabel(offer);
              const metaBits = [availability, freshness].filter(Boolean);
              return (
                <View
                  key={offer.id}
                  style={[
                    styles.offerRow,
                    {
                      borderTopWidth: index === 0 ? StyleSheet.hairlineWidth : 0,
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderColor: tokens.color.divider,
                      paddingVertical: tokens.space.md,
                      gap: tokens.space.sm,
                    },
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={typeStyle(tokens, 'offerMerchant')} numberOfLines={1}>
                      {offer.merchant?.trim() || PRODUCT_PAGE_COPY.soldBy}
                    </Text>
                    {offer.variant ? <Text style={typeStyle(tokens, 'offerMeta')}>{offer.variant.label}</Text> : null}
                    {metaBits.length ? (
                      <View style={styles.freshnessRow}>
                        {offer.freshness === 'loading' ? (
                          <ActivityIndicator size="small" color={tokens.color.primary} />
                        ) : null}
                        <Text style={typeStyle(tokens, 'offerMeta')} numberOfLines={1}>
                          {metaBits.join(' · ')}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    {offerPrice ? (
                      <Text style={typeStyle(tokens, 'offerPrice')}>{offerPrice}</Text>
                    ) : null}
                    {cta ? (
                      <Pressable
                        onPress={() => void onShop(offer.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`${cta} at ${offer.merchant ?? 'merchant'}`}
                      >
                        <Text style={typeStyle(tokens, 'cta')}>{`${cta} →`}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {page.discovery && (publicActions || !page.offers.length) ? <Pressable accessibilityRole="link" onPress={() => {void (publicActions ? publicActions.onShop() : openProductShopping({catalogProductId:page.productId})).catch(()=>Alert.alert('Shopping options unavailable','Please try again.'));}}><Text style={typeStyle(tokens,'link')}>{page.discovery.label} →</Text></Pressable> : null}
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
      {sections.featured ? (
        <View style={{ gap: tokens.space.sm }}>
          <Text style={typeStyle(tokens, 'sectionTitle')}>{PRODUCT_PAGE_COPY.relatedMedia}</Text>
          <ContentRail gutter={GUTTER} itemPitch={creatorCardWidth + tokens.space.sm} itemGap={tokens.space.sm}>
            {featuredCollections.map(({ media, collection }, index) => (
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
                  <View style={{ height: tokens.lineHeight.micro }} />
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
        <View style={{ gap: tokens.space.sm }}>
          <Text style={typeStyle(tokens, 'sectionTitle')}>{PRODUCT_PAGE_COPY.similar}</Text>
          <ContentRail gutter={GUTTER} itemPitch={relatedWidth + tokens.space.sm}>
            {similar.map((item, index) => (
              <View
                key={item.id}
                style={{
                  width: relatedWidth,
                  marginRight: index === similar.length - 1 ? 0 : tokens.space.sm,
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

      {/* 6. Compare — quiet, gated */}
      {sections.compare && !publicActions ? (
        <View style={{ gap: tokens.space.xs }}>
          <Pressable
            onPress={() => router.push(comparePath([page.productId]) as Href)}
            accessibilityRole="button"
            accessibilityLabel={PRODUCT_PAGE_COPY.compare}
          >
            <Text style={typeStyle(tokens, 'link')}>{`${PRODUCT_PAGE_COPY.compare} →`}</Text>
          </Pressable>
          <Text style={typeStyle(tokens, 'tileMeta')}>{PRODUCT_PAGE_COPY.compareHint}</Text>
        </View>
      ) : null}

      {!publicActions || reviewResult ? <AiReviewSheet
        visible={reviewOpen}
        product={product}
        onClose={() => setReviewOpen(false)}
        preloaded={reviewResult}
        hideInternalStatus
      /> : null}
      {playingSource ? <PlaceSourceVideoModal key={playingSource.url} source={playingSource} onClose={() => setPlayingSource(null)} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  identity: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  identityImageWrap: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  identityImage: {
    overflow: 'hidden',
  },
  identityCopy: {
    flex: 1,
    minWidth: 0,
  },
  offerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  freshnessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  updatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
});
