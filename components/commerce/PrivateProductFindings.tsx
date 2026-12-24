import { PrivateProductThumbnail } from '@/components/commerce/PrivateProductThumbnail';
import { CardActionButton } from '@/components/ui/CardActionButton';
import { appAlerts } from '@/src/ui/appAlert';
import { findListingOffer } from '@/src/ui/productPage';
import { savedCardShopping } from '@/src/ui/savedCardShopping';
import { CardMediaActions } from './CardMediaActions';
import { ShoppingOptionsSheet } from './ShoppingOptionsSheet';
import React, { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { createOfferCache } from '@/src/services/offerCache';
import { commerceScope } from '@/src/services/commerceCountry';
import { findApi } from '@/src/services/findApi';
import type { PrivateFinding, SavedMerchantListing } from '@/backend/src/user-import/find/contract';
import { FindImage } from '@/components/find/FindImage';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { raisedCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { CARD_NAME_PROPS, PRODUCT_CARD_LAYOUT, gridCardLayout } from '@/src/ui/productCardLayout';

export function usePrivateProductFindings(owner?: string, revision = 0) {
  const [state, setState] = useState<{ owner: string; rows: PrivateFinding[] } | null>(null);
  useFocusEffect(useCallback(() => {
    if (!owner) {
      setState(null);
      return;
    }
    let active = true;
    void findApi.privateFindings().then(rows => {
      if (active) setState({ owner, rows });
    }).catch(() => {
      if (active) setState(current => current?.owner === owner ? current : { owner, rows: [] });
    });
    return () => { active = false; };
  }, [owner, revision]));
  return { rows: state?.owner === owner ? state?.rows ?? [] : [], loading: Boolean(owner && state?.owner !== owner) };
}

// Cache only the picker. Direct links and every selection always go through a new authenticated lookup.
const privateChoices = createOfferCache<SavedMerchantListing[]>(15_000, 16);

export function PrivateProductFindingCard({ finding, onOpenSource, sourceImage, onRemove }: {
  finding: PrivateFinding; onOpenSource?: () => void; sourceImage?: boolean; onRemove: () => void;
}) {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const layout = gridCardLayout(tokens);
  const imageStyle = { width: '100%' as const, aspectRatio: PRODUCT_CARD_LAYOUT.relatedMediaAspect };
  const [opening, setOpening] = useState(false);
  const [choices, setChoices] = useState<SavedMerchantListing[] | null>(null);
  const request = useRef<symbol | null>(null);
  const choiceScope = useRef<string | null>(null);
  useFocusEffect(useCallback(() => {
    setOpening(false);
    setChoices(null);
    return () => { request.current = null; };
  }, [finding.id]));

  async function openShopping(selected?: SavedMerchantListing) {
    if (request.current) return;
    const scope = commerceScope();
    if (selected && scope !== choiceScope.current) {
      setChoices(null);
      return;
    }
    const cached = !selected && privateChoices.peek(scope, finding.id);
    if (cached) {
      choiceScope.current = scope;
      setChoices(cached);
      return;
    }
    const token = Symbol();
    request.current = token;
    setOpening(true);
    try {
      const result = await findApi.findingShopping(finding.id);
      if (request.current !== token) return;
      if (scope !== commerceScope()) { setChoices(null); return; }
      const next = savedCardShopping(result);
      if (next.kind === 'sheet') privateChoices.put(scope, finding.id, next.listings);
      else privateChoices.remove(finding.id);
      if (selected) {
        // Recheck eligibility when the shopper picks a row. Never substitute a different store.
        const current = result.listings.find(row => row.id === selected.id && row.url === selected.url);
        if (!current) {
          setChoices(null);
          throw new Error('Listing expired');
        }
        await Linking.openURL(selected.url);
        if (request.current === token) setChoices(null);
      } else if (next.kind === 'sheet') {
        choiceScope.current = scope;
        setChoices(next.listings);
      } else {
        await Linking.openURL(next.url);
      }
    } catch {
      if (request.current === token) privateChoices.remove(finding.id);
      if (request.current === token) appAlerts.alert('Couldn’t open shopping options', 'Please try again.');
    } finally {
      if (request.current === token) {
        request.current = null;
        setOpening(false);
      }
    }
  }

  const sources = finding.merchantProviders ?? [];
  return (
    <View style={raisedCardChrome(tokens)}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${finding.title}, saved privately`}
        onPress={() => router.push(`/stash/private-product/${finding.id}` as Href)}
        style={({ pressed }) => ({ opacity: pressed ? tokens.motion.pressOpacity : 1 })}>
        <View style={layout.media}>
          <FindImage url={finding.imageUrl} cacheKey={finding.id} style={imageStyle}
            fallback={<PrivateProductThumbnail id={finding.id} contentFit="cover" similarImage={finding.similarImage} savedFinding style={imageStyle}/>}/>
          <CardMediaActions title={finding.title} sourceImage={sourceImage} onPlay={onOpenSource} onRemove={onRemove} />
        </View>
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: tokens.color.divider }} />
        <View style={layout.body}>
          <Text {...CARD_NAME_PROPS} style={typeStyle(tokens, 'gridCardTitle')}>{finding.title}</Text>
          <Text numberOfLines={1} style={typeStyle(tokens, 'tileMeta')}>Saved privately</Text>
        </View>
      </Pressable>
      <CardActionButton footer label="Shop options" sources={sources} icon="search-outline"
          accessibilityLabel={`Shopping options for ${finding.title}`} disabled={opening} onPress={() => openShopping()} />
      {choices && <ShoppingOptionsSheet title={finding.title} disabled={opening}
        thumbnail={<FindImage url={finding.imageUrl} cacheKey={finding.id} style={StyleSheet.absoluteFill}
          fallback={<PrivateProductThumbnail id={finding.id} contentFit="cover" similarImage={finding.similarImage} savedFinding style={StyleSheet.absoluteFill} />}/>}
        offers={choices.map(row => ({
          id: row.id, merchant: row.merchant, ...findListingOffer(row, finding.exact === true), price: null, currency: null, availability: null,
          qualification: row.qualification ?? undefined, freshness: 'stored',
        }))}
        onOfferPress={id => {
          const selected = choices.find(row => row.id === id);
          if (selected) void openShopping(selected);
        }}
        onClose={() => { request.current = null; setOpening(false); setChoices(null); }} />}
    </View>
  );
}
