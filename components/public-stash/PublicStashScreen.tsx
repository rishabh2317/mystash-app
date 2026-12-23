import { publicShopColumns } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { PublicBuySheet } from './PublicBuySheet';
import { publicStashTitle, stashFirstName } from '@/backend/src/public-stash/identity';
import { fetchMe } from '@/src/services/userApi';
import { OwnerPreviewBadge } from './OwnerPreviewBadge';
import { usePublicStashPages } from '@/src/public-stash/usePublicStashPages';
import { EmptyState } from '@/components/status/EmptyState';
import { PublicAppActions } from './PublicAppActions';
import { PlaceCard } from '@/components/place/PlaceCard';
import { sharePublicStash } from '@/src/public-stash/share';
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Pressable, RefreshControl, useWindowDimensions, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StashScrollFrame, StashScrollList } from '@/components/commerce/StashScrollFrame';
import { StashTabs } from '@/components/commerce/StashTabs';
import { PublicStashCover, publicColumn } from './PublicStashCover';
import { ProductCardSkeleton } from '@/components/commerce/ProductCardSkeleton';
import { PlaceCardSkeleton } from '@/components/place/PlaceCardSkeleton';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { BackButton } from '@/components/chrome/BackButton';
import { Text } from '@/components/ui/Text';
import { typeStyle } from '@/src/theme/typography';
import { PUBLIC_STASH_GLASS } from '@/src/theme/tokens';
import { StashGlass } from './StashGlass';
import { ProductCard } from '@/components/commerce/ProductCard';
import { FailureState } from '@/components/status/FailureState';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';
import { catalogViewFromProductPage } from '@/src/ui/productPage';
import { type StashItem } from '@/src/services/publicStashApi';
import { useStashMeasurement } from '@/src/public-stash/useStashMeasurement';
import { PublicPlaceImage } from './PublicPlaceImage';

export default function PublicStashScreen() {
  const params = useLocalSearchParams<{ publicId: string; preview?: string }>(),
    id = String(params.publicId),
    preview = params.preview === '1';
  const { user, loading } = useAuth(),
    { tokens } = useThemeMode(),
    { width, fontScale } = useWindowDimensions();
  const [requested, setTab] = useState<'products' | 'places'>('products');
  const scope = JSON.stringify([id, preview, user?.id]);
  const columns = publicShopColumns(width, fontScale);
  const {
    page,
    other,
    otherRestore,
    switching,
    busy,
    error: failure,
    load,
    restore,
    saveOffset,
  } = usePublicStashPages(id, preview, user?.id, requested, loading);
  const tab = page?.tab ?? requested;
  const [selected, selectProduct] = useState<StashItem | null>(null);
  const shopping =
    selected && page?.tab === 'products'
      ? page.items.find((row) => row.id === selected.id && row.namespace === selected.namespace)
      : undefined;
  useEffect(() => {
    if (!shopping) selectProduct(null);
  }, [shopping]);
  const error = page ? null : failure;
  useStashMeasurement(page?.publicId, 'stash', undefined, undefined, preview);
  const { top, bottom } = useSafeAreaInsets();
  const gutter = tokens.space.screenGutter;
  const halfGap = tokens.space.gridGap / 2;
  const cell = { flex: 1 / columns, padding: halfGap };
  // Preview older servers during development only. Never infer a visitor's name from their session.
  const [localOwner, setLocalOwner] = useState<{ key: string; name: string | null } | null>(null);
  const legacyPreview =
    __DEV__ && preview && user && page && page.curator.firstName === undefined ? page.curator.username : null;
  const ownerKey = JSON.stringify([id, user?.id, legacyPreview]);
  useEffect(() => {
    if (!legacyPreview || localOwner?.key === ownerKey) return;
    let current = true;
    void fetchMe()
      .then((me) => {
        if (current && me.userId === user?.id && me.username === legacyPreview) {
          setLocalOwner({ key: ownerKey, name: stashFirstName(me.displayName) });
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [legacyPreview, ownerKey, user?.id, localOwner?.key]);
  const title = publicStashTitle(
    page?.curator.username,
    legacyPreview && localOwner?.key === ownerKey ? localOwner.name : page?.curator.firstName,
  );
  const glass = PUBLIC_STASH_GLASS[tokens.mode];
  const control = {
    width: 40,
    height: 40,
    borderRadius: tokens.radius.pill,
    backgroundColor: glass.pane,
    borderWidth: 1,
    borderColor: glass.edge,
    justifyContent: 'center',
    alignItems: 'center',
  } as const;
  const toolbar = (
    <View
      style={{
        paddingTop: top + tokens.space.xs,
        paddingHorizontal: gutter,
        paddingBottom: tokens.space.sm,
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.space.xs,
      }}
    >
      <StashGlass toolbar />
      <View style={control}>
        <BackButton />
      </View>
      <Text
        accessibilityRole="header"
        numberOfLines={2}
        adjustsFontSizeToFit
        minimumFontScale={0.84}
        style={[typeStyle(tokens, 'chromeTitle'), { flex: 1, minWidth: 0, color: glass.ink }]}
      >
        {title}
      </Text>
      {page && preview ? (
        <OwnerPreviewBadge compact />
      ) : page ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share Public Stash"
          hitSlop={4}
          style={({ pressed }) => [control, { opacity: pressed ? tokens.motion.pressOpacity : 1 }]}
          onPress={() => void sharePublicStash(id)}
        >
          <Ionicons name="share-outline" size={ICON.card} color={glass.ink} />
        </Pressable>
      ) : null}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: tokens.color.canvasSoft }}>
      <StashScrollFrame
        pinnedToolbar={toolbar}
        scrollKey={scope + tab}
        initialOffset={restore}
        header={error ? null : <PublicStashCover key={scope} page={page ?? null} other={other} />}
        controls={
          error ? null : (
            <View style={[publicColumn, { paddingHorizontal: gutter }]}>
              <StashTabs active={tab} pending={switching ? requested : undefined} onChange={setTab} />
            </View>
          )
        }
      >
        {error ? (
          <FailureState
            error={error}
            title="Stash unavailable"
            message="This Stash may be private or no longer available."
            onRetry={() => void load()}
            fill
          />
        ) : (
          [page, other].map((visiblePage, index) => {
            if (index && !visiblePage) return null;
            const active = index === 0;
            const page = visiblePage;
            const tab = page?.tab ?? requested;
            return (
              <View
                key={`${columns}:${scope}:${tab}`}
                pointerEvents={active ? 'auto' : 'none'}
                accessibilityElementsHidden={!active}
                importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
                style={[StyleSheet.absoluteFill, { opacity: active ? 1 : 0 }]}
              >
                <StashScrollList<StashItem>
                  inactive={!active}
                  key={page ? 'ready' : 'pending'}
                  restoreOffset={page ? (active ? restore : otherRestore) : 0}
                  rememberOffset={active && page ? saveOffset : undefined}
                  ListFooterComponent={
                    active && failure && page?.nextCursor ? (
                      <FailureState
                        variant="inline"
                        error={failure}
                        title="Couldn’t load more"
                        onRetry={() => void load(page.nextCursor!)}
                      />
                    ) : null
                  }
                  data={page?.items ?? []}
                  numColumns={columns}
                  keyExtractor={(item) => `${item.namespace ?? 'place'}:${item.id}`}
                  style={{ flex: 1 }}
                  contentContainerStyle={[
                    publicColumn,
                    {
                      paddingHorizontal: gutter - halfGap,
                      paddingTop: halfGap,
                      paddingBottom: bottom + gutter,
                    },
                  ]}
                  refreshControl={
                    <RefreshControl
                      enabled={active && !switching}
                      refreshing={active && !!page && busy && !switching}
                      onRefresh={() => void load()}
                    />
                  }
                  onEndReached={() => {
                    if (active && !switching && page?.nextCursor && !busy && !failure)
                      void load(page.nextCursor);
                  }}
                  onEndReachedThreshold={0.5}
                  ListEmptyComponent={
                    page ? (
                      <EmptyState title={`No ${tab} published yet`} />
                    ) : (
                      <View style={{ flexDirection: 'row' }}>
                        {Array.from({ length: columns }, (_, index) => (
                          <View key={index} style={cell}>
                            {tab === 'products' ? (
                              <ProductCardSkeleton variant="related" />
                            ) : (
                              <PlaceCardSkeleton />
                            )}
                          </View>
                        ))}
                      </View>
                    )
                  }
                  renderItem={({ item }) => (
                    <View style={cell}>
                      <PublishedTile onBuy={selectProduct} tab={tab} item={item} id={id} preview={preview} />
                    </View>
                  )}
                />
              </View>
            );
          })
        )}
      </StashScrollFrame>
      {shopping && (
        <PublicBuySheet
          key={scope + shopping.id}
          stash={id}
          item={shopping}
          visitor={user?.id ?? 'guest'}
          preview={preview}
          onClose={() => selectProduct(null)}
        />
      )}
      <PublicAppActions path={`/stash/${id}`} />
    </View>
  );
}

// Both lists remain mounted. Changing the selected tab should not reconstruct
// every card or restart its image work.
const PublishedTile = React.memo(function PublishedTile({
  tab,
  item,
  onBuy,
  id,
  preview,
}: {
  tab: 'products' | 'places';
  item: StashItem;
  onBuy: (item: StashItem) => void;
  id: string;
  preview: boolean;
}) {
  const router = useRouter();
  const open = (item: StashItem) => {
    const path =
      tab === 'products'
        ? `/stash/${id}/products/${item.namespace}/${item.id}`
        : `/stash/${id}/places/${item.id}`;
    const params = new URLSearchParams();
    if (preview) params.set('preview', '1');
    router.push((params.toString() ? path + '?' + params.toString() : path) as Href);
  };
  return tab === 'products' ? (
    <ProductCard
      publicRead
      product={{
        ...catalogViewFromProductPage({
          productId: item.id,
          shoppingProductId: item.namespace === 'catalog' ? item.id : null,
          title: item.title,
          brand: item.brand ?? null,
          category: null,
          heroImage: item.image ?? null,
          galleryImages: [],
          price: null,
          currency: null,
          merchant: null,
          description: null,
          specifications: {},
          offers: [],
          canShop: false,
          source: null,
          relatedMedia: [],
          reviews: null,
          detailsUpdating: false,
        }),
        merchantProviders: item.merchantProviders,
      }}
      variant="related"
      onBuy={() => onBuy(item)}
      onPress={() => open(item)}
    />
  ) : (
    <PlaceCard
      publicRead
      onPress={() => open(item)}
      item={{
        kind: 'resolved',
        id: item.id,
        name: item.title,
        category: item.category ?? null,
        localityLabel: [item.city, item.country].filter(Boolean).join(', '),
        formattedAddress: null,
        image: null,
        destination: {
          kind: 'google_search',
          query: item.title,
          url: `https://www.google.com/search?q=${encodeURIComponent([item.title, item.city, item.country].filter(Boolean).join(' '))}`,
        },
      }}
      onSearch={(url) => void Linking.openURL(url)}
      media={
        <PublicPlaceImage
          stash={id}
          id={item.id}
          name={item.title}
          stored={item.photo}
          preview={preview}
          style={{ width: '100%', aspectRatio: 1 }}
        />
      }
    />
  );
});
