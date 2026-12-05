import { MerchantBadges } from '@/components/commerce/MerchantBadges';
import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { findApi } from '@/src/services/findApi';
import type { PrivateFinding } from '@/backend/src/user-import/find/contract';
import { PrivateFindImage } from '@/components/find/PrivateFindImage';
import { FindImage } from '@/components/find/FindImage';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { PRODUCT_CARD_LAYOUT } from '@/src/ui/productCardLayout';

export function usePrivateProductFindings(owner?: string) {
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
  }, [owner]));
  return { rows: state?.owner === owner ? state?.rows ?? [] : [], loading: Boolean(owner && state?.owner !== owner) };
}

export function PrivateProductFindingCard({ finding }: { finding: PrivateFinding }) {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const inset = PRODUCT_CARD_LAYOUT.relatedInset;
  const imageStyle = { width: '100%' as const, aspectRatio: PRODUCT_CARD_LAYOUT.relatedMediaAspect, borderRadius: tokens.radius.md, overflow: 'hidden' as const };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${finding.title}, saved privately`}
      onPress={() => router.push(`/stash/private-product/${finding.id}` as Href)}
      style={({ pressed }) => ({
        ...outlineCardChrome(tokens), borderRadius: tokens.radius.lg, padding: inset,
        opacity: pressed ? tokens.motion.pressOpacity : 1,
      })}>
      {finding.imageUrl
        ? <FindImage url={finding.imageUrl} cacheKey={finding.id} style={imageStyle} />
        : <PrivateFindImage id={finding.id} savedFinding style={imageStyle} />}
      <View style={{ height: StyleSheet.hairlineWidth, marginTop: inset, backgroundColor: tokens.color.divider }} />
      <View style={{ paddingTop: tokens.space.xs, paddingHorizontal: 2, gap: 2 }}>
        <Text numberOfLines={1} style={typeStyle(tokens, 'tileTitle')}>{finding.title}</Text>
        <Text numberOfLines={1} style={typeStyle(tokens, 'tileMeta')}>Saved privately</Text>
        <MerchantBadges sources={finding.merchantProviders ?? []}/>
      </View>
    </Pressable>
  );
}
