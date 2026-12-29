import { placeCredit } from '@/src/ui/placeCredit';
import { METRICS } from '@/src/theme/tokens';
import { OwnerPreviewBadge } from './OwnerPreviewBadge';
import { usePublicStashRefresh } from '@/src/public-stash/usePublicStashRefresh';
import { PublicAppActions } from './PublicAppActions';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Pressable, ScrollView, Linking, Platform } from 'react-native';
import { useCommerceCountry } from '@/contexts/CommerceCountryContext';
import { useProductScrollTitle } from '@/components/product/useProductScrollTitle';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { useLocalSearchParams, useRouter, type Href, useFocusEffect } from 'expo-router';
import { TopBar } from '@/components/chrome/TopBar';
import { Text } from '@/components/ui/Text';
import { ProductPageSkeleton } from '@/components/product/ProductPageSkeleton';
import { ProductPage } from '@/components/product/ProductPage';
import { FailureState } from '@/components/status/FailureState';
import { TextBlockSkeleton } from '@/components/status/TextBlockSkeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { hydrateProductPage } from '@/src/services/productPageMap';
import type { ProductPageView } from '@/src/types/productPage';
import { publicStashRequest, type StashPlace } from '@/src/services/publicStashApi';
import { analyticsHeaders } from '@/src/analytics/client';
import { newEventId } from '@/src/services/newEventId';
import { merchantBrowserPath } from '@/src/ui/merchantBrowser';
import { useStashMeasurement } from '@/src/public-stash/useStashMeasurement';
import { PublicPlaceImage } from './PublicPlaceImage';
export default function PublicItemScreen() {
  const params = useLocalSearchParams<{
    publicId: string;
    productId?: string;
    placeId?: string;
    namespace?: string;
    preview?: string;
    section?: string;
  }>();
  const stash = String(params.publicId),
    id = String(params.productId ?? params.placeId),
    kind = params.productId ? 'product' : 'place',
    namespace = kind === 'place' ? 'place' : params.namespace === 'catalog' ? 'catalog' : 'discovered',
    preview = params.preview === '1';
  const { user } = useAuth(),
    router = useRouter(),
    { tokens } = useThemeMode();
  const [loadedPage, setPage] = useState<ProductPageView | null>(null),
    [loadedPlace, setPlace] = useState<StashPlace | null>(null),
    [error, setError] = useState<unknown>(null),
    [saved, setSaved] = useState(false),
    [saving, setSaving] = useState(false),
    [resolvedCountry, setResolvedCountry] = useState('');
  const { snapshot } = useCommerceCountry();
  const country = kind === 'product' && user ? (snapshot?.country ?? '') : '';
  const locale = Intl.DateTimeFormat().resolvedOptions().locale;
  const loadedScope = useRef(''),
    scope = `${stash}:${id}:${namespace}:${preview}:${country}:${user?.id ?? 'guest'}`;
  const page = loadedScope.current === scope ? loadedPage : null,
    place = loadedScope.current === scope ? loadedPlace : null;
  const generation = useRef(0),
    account = useRef(user?.id);
  account.current = user?.id;
  const { titleContent, onCollapse } = useProductScrollTitle(page);
  const base = `/public-stashes/${stash}/${kind === 'product' ? `products/${namespace}/${id}` : `places/${id}`}`;
  const load = useCallback(async () => {
    const ticket = ++generation.current;
    setError(null);
    try {
      if (kind === 'product') {
        const raw = await publicStashRequest<unknown>(
          `${base}/page?country=${country}&locale=${encodeURIComponent(locale)}${preview ? '&preview=1' : ''}`,
          {},
          user?.id ?? null,
        );
        const p = hydrateProductPage(raw);
        if (!p) throw Error('Product unavailable');
        if (ticket === generation.current) {
          loadedScope.current = scope;
          setPage(p);
          setSaved(p.viewerSaved === true);
          const resolved = (raw as { commerceCountry?: string }).commerceCountry;
          setResolvedCountry(resolved || country);
        }
      } else {
        const p = await publicStashRequest<StashPlace>(`${base}${preview ? '?preview=1' : ''}`);
        if (ticket === generation.current) {
          loadedScope.current = scope;
          setPlace(p);
          setSaved(p.viewerSaved === true);
        }
      }
    } catch (e) {
      if (ticket === generation.current) {
        setPage(null);
        setPlace(null);
        setError(e);
      }
    }
  }, [base, country, preview, kind, user?.id, scope, locale]);
  useFocusEffect(
    useCallback(() => {
      setPage(null);
      setPlace(null);
      setSaved(false);
      void load();
      return () => {
        generation.current++;
      };
    }, [load]),
  );
  usePublicStashRefresh(load);
  useStashMeasurement(
    page || place ? stash : undefined,
    kind,
    id,
    namespace === 'place' ? undefined : namespace,
    preview,
  );
  const save = useCallback(async () => {
    if (saved || saving || preview) return;
    if (!user) {
      router.push(`/stash/${stash}/sign-in?kind=${kind}&namespace=${namespace}&itemId=${id}` as Href);
      return;
    }
    const owner = user.id;
    setSaving(true);
    try {
      await publicStashRequest(
        `/public-stashes/${stash}/items/save`,
        { method: 'POST', body: JSON.stringify({ kind, namespace, itemId: id }) },
        owner,
      );
      if (account.current === owner) setSaved(true);
    } catch (e) {
      if (account.current === owner) Alert.alert('Save', e instanceof Error ? e.message : 'Couldn’t save.');
    } finally {
      if (account.current === owner) setSaving(false);
    }
  }, [saved, saving, preview, user, router, stash, kind, namespace, id]);
  const shop = useCallback(
    async (offerId?: string) => {
      try {
        const headers = analyticsHeaders(),
          eventId = newEventId();
        const result = await publicStashRequest<{ url: string; merchantName: string | null }>(
          `${base}/outbound?format=json&country=${resolvedCountry || country}&locale=${encodeURIComponent(locale)}&eventId=${eventId}${offerId ? `&offerId=${encodeURIComponent(offerId)}` : '&discovery=1'}`,
          { headers: { ...headers, 'x-mystash-outbound-id': eventId } },
          user?.id ?? null,
        );
        if (account.current !== user?.id) return;
        if (Platform.OS === 'web') await Linking.openURL(result.url);
        else router.push(merchantBrowserPath(result.url, result.merchantName) as Href);
      } catch (e) {
        Alert.alert('Shopping', e instanceof Error ? e.message : 'Link unavailable');
      }
    },
    [base, country, resolvedCountry, locale, router, user?.id],
  );
  const actions = useMemo(
    () => ({ onSave: () => void save(), onShop: shop, saved, canSave: !preview }),
    [save, shop, saved, preview],
  );
  const title = kind === 'product' ? 'Product' : 'Place';
  return (
    <View style={{ flex: 1, backgroundColor: tokens.color.canvas }}>
      <TopBar
        mode="page"
        title={title}
        titleContent={titleContent}
        showBack
        showBag={false}
        trailing={preview && (page || place) ? <OwnerPreviewBadge /> : undefined}
      />
      {error ? (
        <FailureState error={error} title="Item unavailable" onRetry={() => void load()} fill />
      ) : kind === 'product' ? (
        page ? (
          <ProductPage
            page={page}
            publicActions={actions}
            openOffers={params.section === 'offers'}
            onCollapse={onCollapse}
          />
        ) : (
          <ProductPageSkeleton />
        )
      ) : place ? (
        <ScrollView
          contentContainerStyle={{ padding: METRICS.space.md, gap: METRICS.space.md, maxWidth: 900, width: '100%', alignSelf: 'center' }}
        >
          <PublicPlaceImage
            allowGoogle
            key={stash + id + preview}
            stash={stash}
            id={id}
            name={place.name}
            preview={preview}
            style={{ width: '100%', aspectRatio: 1.6, borderRadius: tokens.radius.lg }}
          />
          <Text style={typeStyle(tokens, 'sectionTitle')}>{place.name}</Text>
          <Text style={typeStyle(tokens, 'body')}>
            {place.formattedAddress ?? [place.locality, place.city, place.country].filter(Boolean).join(', ')}
          </Text>
          {place.category ? <Text style={typeStyle(tokens, 'bodyMuted')}>{place.category}</Text> : null}
          {placeCredit(place.provider) ? <Text accessibilityRole="link" style={typeStyle(tokens,'bodyMuted')}
            onPress={() => void Linking.openURL(placeCredit(place.provider)!.url)}>{placeCredit(place.provider)?.label}</Text> : null}
          {place.mapsUrl ? (
            <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(place.mapsUrl!)}>
              <Text style={typeStyle(tokens, 'link')}>Open in Maps</Text>
            </Pressable>
          ) : null}
          {place.latitude !== null && place.longitude !== null ? (
            <Pressable
              accessibilityRole="link"
              onPress={() =>
                void Linking.openURL(
                  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${place.latitude},${place.longitude}`)}`,
                )
              }
            >
              <Text style={typeStyle(tokens, 'link')}>Get directions</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="link"
            onPress={() =>
              void Linking.openURL(
                `https://www.google.com/search?q=${encodeURIComponent([place.name, place.city, place.country].filter(Boolean).join(' '))}`,
              )
            }
          >
            <Text style={typeStyle(tokens, 'link')}>Search Google</Text>
          </Pressable>
          {!preview ? (
            <Pressable
              accessibilityRole="button"
              disabled={saving || saved}
              onPress={() => void save()}
              style={{ minHeight: 44 }}
            >
              <Text style={typeStyle(tokens, 'link')}>
                {saved ? 'Saved' : saving ? 'Saving…' : 'Stash it'}
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      ) : (
        <TextBlockSkeleton />
      )}
      <PublicAppActions
        path={
          kind === 'product' ? `/stash/${stash}/products/${namespace}/${id}` : `/stash/${stash}/places/${id}`
        }
      />
    </View>
  );
}
