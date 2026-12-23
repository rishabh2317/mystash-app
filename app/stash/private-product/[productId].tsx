import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { PrivateFinding } from '@/backend/src/user-import/find/contract';
import { OverflowMenu } from '@/components/chrome/OverflowMenu';
import { TopBar } from '@/components/chrome/TopBar';
import { usePrivateProductImage } from '@/components/product/usePrivateProductImage';
import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { findApi } from '@/src/services/findApi';
import { typeStyle } from '@/src/theme/typography';
import { ProductPageSkeleton } from '@/components/product/ProductPageSkeleton';
import { ProductDetailFrame } from '@/components/product/ProductDetailFrame';
import { ProductSourceCard } from '@/components/product/ProductSourceCard';
import { useProductScrollTitle } from '@/components/product/useProductScrollTitle';
import { savedProductSummary } from '@/src/ui/productFacts';
import { MerchantGroup, MerchantOption } from '@/components/commerce/ShoppingOptionsSheet';
import { CardActionButton } from '@/components/ui/CardActionButton';
import { findListingOffer, productPageOfferCta } from '@/src/ui/productPage';
import { savedFindShopping, type SavedShopping, type SavedSource } from '@/src/ui/savedFindShopping';
import { safeFindUrl, findDetailPath } from '@/src/ui/find';

export default function PrivateProductDetail() {
  const { productId } = useLocalSearchParams<{ productId: string }>();
  const { user, loading } = useAuth();
  return (
    <SavedFind
      key={JSON.stringify([user?.id, productId])}
      productId={productId}
      signedIn={!!user}
      authLoading={loading}
    />
  );
}

function SavedFind({
  productId,
  signedIn,
  authLoading,
}: {
  productId: string;
  signedIn: boolean;
  authLoading: boolean;
}) {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const insets = useSafeAreaInsets();
  const [item, setItem] = useState<PrivateFinding | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<'shop' | 'remove' | null>(null);
  const active = React.useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!signedIn) return;
    let current = true;
    setStatus('loading');
    void findApi
      .privateFindings()
      .then((rows) => {
        if (!current) return;
        const result = rows.find((row) => row.id === productId);
        setItem(result ?? null);
        setStatus(result ? 'ready' : 'missing');
      })
      .catch(() => {
        if (current) setStatus('error');
      });
    return () => {
      current = false;
    };
  }, [signedIn, productId, attempt]);

  const [shopping, setShopping] = useState<SavedShopping | 'error' | null>(null);
  const [source, setSource] = useState<SavedSource | null>(null);
  const [shopAttempt, setShopAttempt] = useState(0);
  useEffect(() => {
    if (!item) return;
    let current = true;
    setShopping(null);
    setSource(null);
    void savedFindShopping(item, findApi, (value) => {
      if (current) setSource(value);
    })
      .then((value) => {
        if (current) setShopping(value);
      })
      .catch(() => {
        if (current) setShopping('error');
      });
    return () => {
      current = false;
    };
  }, [item, shopAttempt]);

  const summary = item ? savedProductSummary(item) : null;
  const { capture, retry } = usePrivateProductImage(item?.id, true, item?.similarImage);
  const { titleContent, onCollapse } = useProductScrollTitle(summary, capture);
  const opening = React.useRef(false);
  const [selectedListing, setSelectedListing] = useState<string | null>(null);
  const commonNote =
    shopping &&
    shopping !== 'error' &&
    shopping.kind === 'listings' &&
    shopping.listings.every((row) => row.qualification === shopping.listings[0]?.qualification)
      ? shopping.listings[0]?.qualification
      : null;
  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/stash');
  }

  async function openShopping(resolve: () => Promise<string> | string, listingId?: string) {
    if (opening.current || pending) return;
    opening.current = true;
    setSelectedListing(listingId ?? null);
    setPending('shop');
    try {
      const destination = safeFindUrl(await resolve());
      if (!active.current) return;
      if (!destination) throw new Error('Missing destination');
      await Linking.openURL(destination);
    } catch {
      if (active.current) Alert.alert('Couldn’t open shopping options', 'Please try again.');
    } finally {
      opening.current = false;
      if (active.current) setSelectedListing(null);
      if (active.current) setPending(null);
    }
  }

  function confirmRemoval() {
    Alert.alert('Remove from My Stash?', item?.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          if (!active.current) return;
          setPending('remove');
          try {
            await findApi.removeFinding(productId);
            if (active.current) goBack();
          } catch {
            if (active.current) {
              setPending(null);
              Alert.alert('Couldn’t remove this find', 'Please try again.');
            }
          }
        },
      },
    ]);
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: tokens.color.canvasSoft,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <TopBar
        mode="page"
        title="Saved find"
        titleContent={titleContent}
        showBack
        onBack={goBack}
        trailing={
          item && !pending ? (
            <OverflowMenu
              accessibilityLabel="Saved find actions"
              items={[
                {
                  id: 'remove',
                  label: 'Remove from My Stash',
                  icon: 'trash-outline',
                  destructive: true,
                  onPress: confirmRemoval,
                },
              ]}
            />
          ) : null
        }
      />
      {item && summary ? (
        <ProductDetailFrame
          page={summary}
          capture={capture}
          gutter={tokens.space.md}
          bottom={insets.bottom}
          onCollapse={onCollapse}
          observed={item.observation?.attributes}
          summary={
            <View style={{ gap: tokens.space.xxs }}>
              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs, flexWrap: 'wrap' }}
              >
                <Ionicons name="lock-closed-outline" size={ICON.metadata} color={tokens.color.textMuted} />
                <Text style={typeStyle(tokens, 'caption')}>Private</Text>
                <Text style={typeStyle(tokens, 'caption')}>·</Text>
                <Text style={typeStyle(tokens, 'caption')}>
                  {item.exact ? 'Exact match' : 'Exact product unconfirmed'}
                </Text>
              </View>
              {retry}
            </View>
          }
        >
          <View style={{ gap: tokens.space.sm }}>
            <Text
              accessibilityRole="header"
              style={[typeStyle(tokens, 'sectionTitle'), { fontFamily: tokens.fontFamily.bold }]}
            >
              {shopping && shopping !== 'error' && shopping.kind !== 'search'
                ? 'Where to shop'
                : 'Shopping options'}
            </Text>
            {shopping === 'error' ? (
              <CardActionButton
                label="Retry shopping options"
                icon="refresh-outline"
                accessibilityLabel="Retry shopping options"
                onPress={() => setShopAttempt((n) => n + 1)}
              />
            ) : !shopping ? (
              <Text style={typeStyle(tokens, 'tileMeta')}>Checking shopping options…</Text>
            ) : shopping.kind === 'listings' ? (
              <>
                <MerchantGroup>
                  {shopping.listings.map((listing) => (
                    <MerchantOption
                      key={listing.id}
                      grouped
                      offer={{
                        id: listing.id,
                        merchant: listing.merchant,
                        ...findListingOffer(listing, item.exact === true),
                        price: null,
                        currency: null,
                        availability: null,
                        freshness: 'stored',
                      }}
                      qualification={commonNote ? undefined : listing.qualification}
                      pending={selectedListing === listing.id}
                      disabled={!!pending}
                      onPress={() =>
                        void openShopping(
                          async () =>
                            (
                              await findApi.resolveListing(
                                shopping.importId,
                                item.id,
                                listing.id,
                                listing.country,
                              )
                            ).url,
                          listing.id,
                        )
                      }
                    />
                  ))}
                </MerchantGroup>
                {!!commonNote && <Text style={typeStyle(tokens, 'caption')}>{commonNote}</Text>}
              </>
            ) : (
              <CardActionButton
                label={
                  shopping.kind === 'store'
                    ? productPageOfferCta(findListingOffer({ verifiedExact: shopping.verifiedExact }, item.exact === true)) +
                      ' · ' +
                      shopping.label
                    : shopping.label
                }
                sources={[shopping.url]}
                icon="search-outline"
                accessibilityLabel={shopping.label + ', ' + item.title}
                disabled={!!pending}
                onPress={() =>
                  void openShopping(async () => {
                    const current = await savedFindShopping(item, findApi);
                    if (current.kind === 'listings' || current.url !== shopping.url) {
                      if (active.current) setShopping(current);
                      throw new Error('Shopping destination revised');
                    }
                    return current.url;
                  })
                }
              />
            )}
          </View>
          {source && (
            <ProductSourceCard
              photo={source.sourceType === 'image'}
              label={
                { image: 'Photo', youtube: 'YouTube', instagram: 'Instagram', web: 'Web' }[source.sourceType]
              }
              title={source.title || 'Open original Find'}
              thumbnail={source.sourceType === 'image' ? null : safeFindUrl(source.thumbnailUrl)}
              onPress={() => router.push(findDetailPath(source.id) as Href)}
            />
          )}
        </ProductDetailFrame>
      ) : status === 'loading' && (authLoading || signedIn) ? (
        <ProductPageSkeleton />
      ) : (
        <View style={{ padding: tokens.space.md, gap: tokens.space.sm }}>
          <Text style={typeStyle(tokens, 'bodyMuted')}>
            {!signedIn && !authLoading
              ? 'Sign in to see your saved find.'
              : status === 'missing'
                ? 'This find is no longer in My Stash.'
                : status === 'error'
                  ? 'Couldn’t load this saved find.'
                  : 'Loading your saved find…'}
          </Text>
          {status === 'error' ? (
            <ActionButton label="Try again" onPress={() => setAttempt((value) => value + 1)} />
          ) : null}
        </View>
      )}
    </View>
  );
}
