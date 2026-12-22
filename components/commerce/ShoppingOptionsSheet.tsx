import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeaderGlow } from '@/components/chrome/HeaderGlow';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_HEADER, PRIMARY_ACTION_COLORS, raisedCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { CATALOG_IMAGE_PLACEHOLDER } from '@/src/types/catalogProduct';
import type { ProductPageOffer } from '@/src/types/productPage';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';
import { FEED_SHOP_COPY } from '@/src/ui/feedShop';
import { merchantProviders } from '@/src/ui/merchantProviders';
import {
  productPageAvailabilityLabel,
  productPageOfferCta,
  productPagePriceFreshnessLabel,
  productPagePriceLabel,
} from '@/src/ui/productPage';
import { MerchantBadgeStack } from './MerchantBadges';
import { ProductPhoto } from './ProductPhoto';

export type OfferDisplay = ProductPageOffer & {
  freshness: 'loading' | 'live' | 'stale' | 'stored';
};

type Props = {
  emptyAction?: React.ReactNode;
  thumbnail?: React.ReactNode;
  title?: string;
  imageUrl?: string | null;
  offers: OfferDisplay[];
  disabled?: boolean;
  loading?: boolean;
  onClose(): void;
  onOfferPress(id: string): void;
};

function MerchantOption({
  offer,
  pending,
  disabled,
  onPress,
}: {
  offer: OfferDisplay;
  pending: boolean;
  disabled: boolean;
  onPress(): void;
}) {
  const { tokens } = useThemeMode();
  const { space, radius } = tokens;
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  const name = offer.merchant?.trim() || offer.merchantDomain?.trim() || 'Merchant';
  const providers = merchantProviders([offer.merchantDomain, name]).slice(0, 1);
  const price = productPagePriceLabel(offer);
  const cta = productPageOfferCta(offer);
  const availability = productPageAvailabilityLabel(offer);
  const freshness =
    offer.freshness === 'stale' && !price ? null : productPagePriceFreshnessLabel(offer.freshness);
  const meta = [availability, freshness].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: pending }}
      accessibilityLabel={[name, offer.variant?.label, price, meta, cta].filter(Boolean).join(', ')}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        raisedCardChrome(tokens),
        styles.row,
        {
          padding: space.sm,
          gap: space.sm,
          minHeight: 72,
          opacity: pressed ? tokens.motion.pressOpacity : disabled && !pending ? 0.6 : 1,
        },
      ]}
    >
      <View
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.center,
          {
            width: 40,
            height: 40,
            borderRadius: radius.md,
            backgroundColor: tokens.color.surfaceSubtle,
          },
        ]}
      >
        {providers.length ? (
          <MerchantBadgeStack providers={providers} badgeSize={34} />
        ) : (
          <Ionicons name="storefront-outline" size={21} color={accent.ink} />
        )}
      </View>
      <View style={[styles.copy, { gap: space.xxs }]}>
        <Text
          style={[typeStyle(tokens, 'offerMerchant'), { fontFamily: tokens.fontFamily.semibold }]}
          numberOfLines={2}
        >
          {name}
        </Text>
        {offer.variant?.label ? (
          <Text style={typeStyle(tokens, 'caption')}>{offer.variant.label}</Text>
        ) : null}
        {price && <Text style={[typeStyle(tokens, 'offerPrice'), { color: accent.ink }]}>{price}</Text>}
        {!!meta && (
          <View style={[styles.row, { gap: space.xxs }]}>
            {offer.freshness === 'loading' && <ActivityIndicator size="small" color={accent.ink} />}
            {offer.freshness === 'live' && (
              <Ionicons name="checkmark-circle" size={13} color={tokens.color.success} />
            )}
            <Text style={[typeStyle(tokens, 'offerMeta'), { flexShrink: 1 }]}>{meta}</Text>
          </View>
        )}
      </View>
      {cta ? (
        <View
          style={[
            styles.row,
            styles.center,
            {
              minWidth: 72,
              minHeight: 36,
              paddingHorizontal: space.sm,
              paddingVertical: space.xs,
              gap: space.xxs,
              borderRadius: radius.sm,
              backgroundColor: accent.fill,
            },
          ]}
        >
          {pending ? (
            <ActivityIndicator size="small" color={accent.onFill} />
          ) : (
            <>
              <Text style={[typeStyle(tokens, 'tileTitle'), { color: accent.onFill }]}>{cta}</Text>
              <Ionicons name="arrow-forward" size={15} color={accent.onFill} />
            </>
          )}
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={16} color={tokens.color.textMuted} />
      )}
    </Pressable>
  );
}

export function ShoppingOptionsSheet({
  emptyAction,
  title,
  imageUrl,
  thumbnail,
  offers,
  disabled = false,
  loading,
  onClose,
  onOfferPress,
}: Props) {
  const insets = useSafeAreaInsets();
  const { tokens } = useThemeMode();
  const { space, radius } = tokens;
  const { height, fontScale } = useWindowDimensions();
  const [selected, setSelected] = useState<string>();
  const compact = height / fontScale < 480;
  const thumbSize = compact ? 40 : 56;
  return (
    <Modal
      visible
      animationType="slide"
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.backdrop, { backgroundColor: tokens.overlay.scrim }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
        />
        <View
          accessibilityViewIsModal
          style={{
            maxHeight: compact ? '92%' : '76%',
            overflow: 'hidden',
            backgroundColor: tokens.color.canvasSoft,
            borderTopLeftRadius: radius.xxl,
            borderTopRightRadius: radius.xxl,
          }}
        >
          <LinearGradient
            colors={FIND_HEADER.gradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{
              paddingHorizontal: space.md,
              paddingTop: space.xs,
              paddingBottom: compact ? space.xs : space.md,
            }}
          >
            <HeaderGlow />
            <View
              style={{
                width: 36,
                height: 4,
                alignSelf: 'center',
                borderRadius: radius.pill,
                backgroundColor: tokens.immersive.ring,
                marginBottom: compact ? space.xxs : space.sm,
              }}
            />
            <View style={[styles.row, { gap: space.sm }]}>
              <View
                style={[
                  styles.center,
                  {
                    overflow: 'hidden',
                    width: thumbSize,
                    height: thumbSize,
                    borderRadius: radius.md,
                    backgroundColor: FIND_HEADER.glass,
                  },
                ]}
              >
                {thumbnail ?? (
                  <ProductPhoto
                    identity={imageUrl || 'shopping'}
                    uri={imageUrl && imageUrl !== CATALOG_IMAGE_PLACEHOLDER ? imageUrl : null}
                    style={StyleSheet.absoluteFill}
                    accessible={false}
                    contentFit="cover"
                    fallback={<Ionicons name="bag-handle-outline" size={24} color={FIND_HEADER.accent} />}
                  />
                )}
              </View>
              <View style={[styles.copy, { gap: space.xxs }]}>
                <Text
                  accessibilityRole="header"
                  style={[typeStyle(tokens, 'chromeTitle'), { color: FIND_HEADER.text }]}
                >
                  {FEED_SHOP_COPY.sheetTitle}
                </Text>
                {!!title && (
                  <Text
                    style={[typeStyle(tokens, 'caption'), { color: FIND_HEADER.muted }]}
                    numberOfLines={compact ? 1 : 2}
                  >
                    {title}
                  </Text>
                )}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={FEED_SHOP_COPY.closeA11y}
                hitSlop={hitSlopToMinTarget(36)}
                onPress={onClose}
                style={({ pressed }) => [
                  styles.center,
                  {
                    width: 36,
                    height: 36,
                    borderRadius: radius.pill,
                    backgroundColor: FIND_HEADER.glass,
                    borderWidth: tokens.stroke.hairline,
                    borderColor: FIND_HEADER.outline,
                    opacity: pressed ? tokens.motion.pressOpacity : 1,
                  },
                ]}
              >
                <Ionicons name="close" size={20} color={FIND_HEADER.text} />
              </Pressable>
            </View>
          </LinearGradient>
          <ScrollView
            style={{ flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              gap: space.sm,
              padding: space.md,
              paddingBottom: Math.max(insets.bottom, space.md),
            }}
          >
            {!loading && !offers.length && emptyAction ? emptyAction : loading || !offers.length ? (
              <View
                accessibilityLiveRegion="polite"
                style={[styles.row, styles.center, { gap: space.sm, paddingVertical: space.md }]}
              >
                {loading && <ActivityIndicator color={PRIMARY_ACTION_COLORS[tokens.mode].ink} />}
                <Text style={typeStyle(tokens, 'bodyMuted')}>
                  {loading ? FEED_SHOP_COPY.loadingMerchants : FEED_SHOP_COPY.noMerchants}
                </Text>
              </View>
            ) : (
              offers.map((offer) => (
                <MerchantOption
                  key={offer.id}
                  offer={offer}
                  disabled={disabled}
                  pending={disabled && selected === offer.id}
                  onPress={() => {
                    setSelected(offer.id);
                    onOfferPress(offer.id);
                  }}
                />
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  copy: { flex: 1, minWidth: 0 },
});
