import { CardActionButton } from '@/components/ui/CardActionButton';
import { appAlerts } from '@/src/ui/appAlert';
import { savedCardShopping } from '@/src/ui/savedCardShopping';
import { CardMediaActions } from './CardMediaActions';
import { ShoppingOptionsSheet } from './ShoppingOptionsSheet';
import React, { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { findApi } from '@/src/services/findApi';
import type { PrivateFinding, SavedMerchantListing } from '@/backend/src/user-import/find/contract';
import { PrivateFindImage } from '@/components/find/PrivateFindImage';
import { FindImage } from '@/components/find/FindImage';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { PRODUCT_CARD_LAYOUT } from '@/src/ui/productCardLayout';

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

export function PrivateProductFindingCard({ finding, onOpenSource, sourceImage, onRemove }: {
  finding: PrivateFinding; onOpenSource?: () => void; sourceImage?: boolean; onRemove: () => void;
}) {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const inset = PRODUCT_CARD_LAYOUT.relatedInset;
  const imageStyle = { width: '100%' as const, aspectRatio: PRODUCT_CARD_LAYOUT.relatedMediaAspect, borderRadius: tokens.radius.md, overflow: 'hidden' as const };
  const [opening, setOpening] = useState(false);
  const [choices, setChoices] = useState<SavedMerchantListing[] | null>(null);
  const request = useRef<symbol | null>(null);
  useFocusEffect(useCallback(() => {
    setOpening(false);
    setChoices(null);
    return () => { request.current = null; };
  }, [finding.id]));

  async function openShopping(selected?: SavedMerchantListing) {
    if (request.current) return;
    const token = Symbol();
    request.current = token;
    setOpening(true);
    try {
      const result = await findApi.findingShopping(finding.id);
      if (request.current !== token) return;
      const next = savedCardShopping(result);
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
        setChoices(next.listings);
      } else {
        await Linking.openURL(next.url);
      }
    } catch {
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
    <View style={{ ...outlineCardChrome(tokens), borderWidth: StyleSheet.hairlineWidth, borderRadius: tokens.radius.lg, padding: inset }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${finding.title}, saved privately`}
        onPress={() => router.push(`/stash/private-product/${finding.id}` as Href)}
        style={({ pressed }) => ({ opacity: pressed ? tokens.motion.pressOpacity : 1 })}>
        <View>
        {<FindImage url={finding.imageUrl} cacheKey={finding.id} style={imageStyle}
            fallback={<PrivateFindImage id={finding.id} similarImage={finding.similarImage} savedFinding style={imageStyle}/>}/>}
          <CardMediaActions title={finding.title} sourceImage={sourceImage} onPlay={onOpenSource} onRemove={onRemove} />
        </View>
        <View style={{ height: StyleSheet.hairlineWidth, marginTop: inset, backgroundColor: tokens.color.divider }} />
        <View style={{ paddingTop: tokens.space.xs, paddingHorizontal: 2, gap: 2 }}>
          <Text numberOfLines={1} style={typeStyle(tokens, 'cardTitle')}>{finding.title}</Text>
          <Text numberOfLines={1} style={typeStyle(tokens, 'tileMeta')}>Saved privately</Text>
        </View>
      </Pressable>
      <View style={{ marginTop: tokens.space.xs }}>
        <CardActionButton label="Shop options" sources={sources} icon="search-outline"
          accessibilityLabel={`Shopping options for ${finding.title}`} disabled={opening} onPress={() => openShopping()} />
      </View>
      {choices && <ShoppingOptionsSheet title={finding.title} disabled={opening}
        offers={choices.map(row => ({
          id: row.id, merchant: row.merchant, action: 'listing', price: null, currency: null, availability: null,
          variant: row.qualification ? { status: 'unconfirmed', label: row.qualification } : undefined, freshness: 'stored',
        }))}
        onOfferPress={id => {
          const selected = choices.find(row => row.id === id);
          if (selected) void openShopping(selected);
        }}
        onClose={() => { request.current = null; setOpening(false); setChoices(null); }} />}
    </View>
  );
}
