import { responsiveLayout } from '@/src/theme/responsive';
import { CardMediaFallback } from '@/components/ui/CardMediaFallback';
import { ICON } from '@/src/theme/controls';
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

import { ShoppingHeaderArt } from '@/components/commerce/ShoppingHeaderArt';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { PRIMARY_ACTION_COLORS, raisedCardChrome } from '@/src/theme/tokens';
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

const logoSize = 40;

export type OfferDisplay = ProductPageOffer & {
  qualification?: string;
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

export function MerchantGroup({children}:React.PropsWithChildren) {
  const {tokens}=useThemeMode();
  return <View style={[raisedCardChrome(tokens, 'grouped'),{paddingHorizontal:tokens.space.sm}]}>
    {React.Children.map(children,(child,index)=><>
      {index>0 && <View style={{height:StyleSheet.hairlineWidth,backgroundColor:tokens.color.divider,marginHorizontal:tokens.space.sm}}/>}
      {child}
    </>)}
  </View>;
}

export function MerchantOption({
  offer,
  grouped = false,
  qualification,
  pending,
  disabled,
  onPress,
}: {
  grouped?: boolean;
  qualification?: string;
  offer: OfferDisplay & { checkedAt?: string | null };
  pending: boolean;
  disabled: boolean;
  onPress(): void;
}) {
  const { tokens } = useThemeMode();
  const { space, radius } = tokens;
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  const { compact, stack } = responsiveLayout(useWindowDimensions());
  const name = (offer.merchant?.trim() || offer.merchantDomain?.trim() || 'Merchant').replace(/^www\./i, '');
  const providers = merchantProviders([offer.merchantDomain, name]).slice(0, 1);
  const price = productPagePriceLabel(offer);
  const cta = productPageOfferCta(offer);
  const availability = productPageAvailabilityLabel(offer);
  const freshness =
    offer.freshness === 'stale' && !price ? null : productPagePriceFreshnessLabel(offer.freshness);
  const checked =
    offer.checkedAt && Number.isFinite(Date.parse(offer.checkedAt)) && !freshness
      ? 'Checked ' + new Date(offer.checkedAt).toLocaleString()
      : null;
  const meta = [availability, freshness, checked].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || !cta, busy: pending }}
      accessibilityLabel={[name, qualification, offer.variant?.label, price, meta, cta].filter(Boolean).join(', ')}
      disabled={disabled || !cta}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          flexWrap: stack ? 'wrap' : 'nowrap',
          paddingHorizontal: grouped ? space.cardPadding : 0,
          paddingVertical: grouped ? space.cardPadding : space.md,
          gap: compact ? space.xs : space.sm,
          minHeight: grouped ? 60 : 68,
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
            width: logoSize,
            height: logoSize,
            borderRadius: radius.md,
            backgroundColor: tokens.color.surfaceSubtle,
          },
        ]}
      >
        {providers.length ? (
          <MerchantBadgeStack providers={providers} badgeSize={grouped ? 34 : 36} />
        ) : (
          <Ionicons name="storefront-outline" size={ICON.card} color={accent.ink} />
        )}
      </View>
      <View style={[styles.copy, { gap: space.metadataGap }, stack && {flexBasis: '70%'}]}>
        <Text
          style={[typeStyle(tokens, 'offerMerchant'), { fontFamily: tokens.fontFamily.semibold }]}
          numberOfLines={2}
        >
          {name}
        </Text>
        {qualification ? <Text style={typeStyle(tokens, 'caption')}>{qualification}</Text> : null}
        {offer.variant?.label ? (
          <Text style={typeStyle(tokens, 'caption')}>{offer.variant.label}</Text>
        ) : null}
        {price && <Text style={[typeStyle(tokens, 'offerPrice'), { color: accent.ink }]}>{price}</Text>}
        {!!meta && (
          <View style={[styles.row, { gap: space.metadataGap }]}>
            {offer.freshness === 'loading' && <ActivityIndicator size="small" color={accent.ink} />}
            {offer.freshness === 'live' && (
              <Ionicons name="checkmark-circle" size={ICON.metadata} color={tokens.color.success} />
            )}
            <Text style={[typeStyle(tokens, 'offerMeta'), { flexShrink: 1 }]}>{meta}</Text>
          </View>
        )}
      </View>
      {cta && (
        <View
          style={[
            styles.row,
            styles.center,
            { gap: space.xs },
            stack && {marginLeft: 'auto', maxWidth: '100%'},
            !grouped && {
              minWidth: 72,
              minHeight: 32,
              paddingHorizontal: space.sm,
              paddingVertical: space.xs,
              borderRadius: radius.pill,
              backgroundColor: accent.tint,
            },
          ]}
        >
          {pending ? (
            <ActivityIndicator size="small" color={accent.ink} />
          ) : (
            <>
              <Text style={[typeStyle(tokens, 'tileTitle'), { color: accent.ink, flexShrink: 1 }]}>{cta}</Text>
              <Ionicons
                name="arrow-up-outline"
                size={grouped ? ICON.compact : ICON.metadata}
                color={accent.ink}
                style={{ transform: [{ rotate: '45deg' }] }}
              />
            </>
          )}
        </View>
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
  const { short, stack } = responsiveLayout(useWindowDimensions());
  const [selected, setSelected] = useState<string>();
  const compact = short || stack;
  const thumbSize = compact ? logoSize : 52;
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  return (
    <Modal
      visible
      animationType="slide"
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.backdrop, { paddingTop: insets.top, backgroundColor: tokens.overlay.scrim }]}>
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
            borderTopLeftRadius: radius.sheet,
            borderTopRightRadius: radius.sheet,
          }}
        >
          <LinearGradient
            colors={[accent.tint, tokens.color.canvasSoft]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={{ paddingHorizontal: space.sheetGutter, paddingTop: space.xs }}
          >
            <ShoppingHeaderArt />
            <View
              style={{
                width: 36,
                height: 4,
                alignSelf: 'center',
                borderRadius: radius.pill,
                backgroundColor: tokens.color.textMuted,
                opacity: 0.28,
                marginBottom: space.xxs,
              }}
            />
            <View style={[styles.row, { gap: space.sm, paddingVertical: compact ? space.xs : space.sm }]}>
              <View
                style={[
                  styles.center,
                  {
                    overflow: 'hidden',
                    width: thumbSize,
                    height: thumbSize,
                    borderRadius: radius.md,
                    backgroundColor: tokens.color.surfaceRaised,
                  },
                ]}
              >
                {thumbnail ?? (
                  <ProductPhoto
                    identity={imageUrl || 'shopping'}
                    uri={imageUrl && imageUrl !== CATALOG_IMAGE_PLACEHOLDER ? imageUrl : null}
                    style={StyleSheet.absoluteFill}
                    accessible={false}
                    contentFit="contain"
                    fallback={<CardMediaFallback icon="bag-handle-outline" />}
                  />
                )}
              </View>
              <View style={[styles.copy, { gap: space.metadataGap }]}>
                <View style={[styles.row, { gap: space.metadataGap }]}>
                  <Ionicons name="bag-handle-outline" size={ICON.compact} color={accent.ink} accessible={false} />
                  <Text accessibilityRole="header" style={[typeStyle(tokens, title ? 'link' : 'chromeTitle'), {flexShrink: 1}]}>
                    {FEED_SHOP_COPY.sheetTitle}
                  </Text>
                </View>
                {!!title && (
                  <Text
                    style={typeStyle(tokens, 'cardTitleLarge')}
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
                    backgroundColor: tokens.color.surfaceRaised,
                    opacity: pressed ? tokens.motion.pressOpacity : 1,
                  },
                ]}
              >
                <Ionicons name="close" size={ICON.toolbar} color={tokens.color.textMuted} />
              </Pressable>
            </View>
          </LinearGradient>
          <ScrollView
            style={{ flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: space.sheetGutter,
              paddingTop: space.xs,
              paddingBottom: Math.max(insets.bottom, space.md),
            }}
          >
            {!loading && !offers.length && emptyAction ? (
              <View style={{ paddingTop: space.md }}>{emptyAction}</View>
            ) : loading || !offers.length ? (
              <View
                accessibilityLiveRegion="polite"
                style={[styles.row, styles.center, { gap: space.sm, paddingVertical: space.md }]}
              >
                {loading && <ActivityIndicator color={PRIMARY_ACTION_COLORS[tokens.mode].ink} />}
                <Text style={[typeStyle(tokens, 'bodyMuted'), {flexShrink: 1}]}>
                  {loading ? FEED_SHOP_COPY.loadingMerchants : FEED_SHOP_COPY.noMerchants}
                </Text>
              </View>
            ) : (
              <MerchantGroup>
                {offers.map((offer) => (
                  <MerchantOption
                    key={offer.id}
                    offer={offer}
                    qualification={offer.qualification}
                    disabled={disabled}
                    pending={disabled && selected === offer.id}
                    onPress={() => {
                      setSelected(offer.id);
                      onOfferPress(offer.id);
                    }}
                  />
                ))}
              </MerchantGroup>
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
