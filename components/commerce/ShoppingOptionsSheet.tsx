import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import type { ProductPageOffer } from '@/src/types/productPage';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';
import {
  FEED_SHOP_COPY,
} from '@/src/ui/feedShop';
import {
  PRODUCT_PAGE_COPY,
  productPageAvailabilityLabel,
  productPageOfferCta,
  productPagePriceFreshnessLabel,
  productPagePriceLabel,
} from '@/src/ui/productPage';

export type OfferDisplay = ProductPageOffer & {
  freshness: 'loading' | 'live' | 'stale' | 'stored';
};

export function ShoppingOptionsSheet({ title, offers, disabled, loading, onClose, onOfferPress }: {
  title?: string;
  offers: OfferDisplay[];
  disabled?: boolean;
  loading?: boolean;
  onClose(): void;
  onOfferPress(id: string): void;
}) {
  const insets = useSafeAreaInsets();
  const { tokens } = useThemeMode();
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: tokens.overlay.scrim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Dismiss" />
        <View
          style={[
            styles.sheet,
            {
              maxHeight: '52%',
              paddingBottom: Math.max(insets.bottom, tokens.space.sm),
              paddingHorizontal: tokens.space.md,
              paddingTop: tokens.space.xs,
              borderTopLeftRadius: tokens.radius.xxl,
              borderTopRightRadius: tokens.radius.xxl,
              backgroundColor: tokens.color.canvas,
              gap: tokens.space.sm,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: tokens.color.border }]} />

          <View style={[styles.headerRow, { gap: tokens.space.xs }]}>
            <Text style={[typeStyle(tokens, 'sectionTitle'), styles.headerTitle]} numberOfLines={1}>
              {FEED_SHOP_COPY.sheetTitle}
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={FEED_SHOP_COPY.closeA11y}
              hitSlop={hitSlopToMinTarget(32)}
              style={({ pressed }) => [
                styles.closeBtn,
                {
                  borderRadius: tokens.radius.pill,
                  backgroundColor: tokens.color.surfaceSubtle,
                  borderColor: tokens.color.border,
                  borderWidth: tokens.stroke.hairline,
                  opacity: controlOpacity(
                    resolveControlPhase({ pressed }),
                    tokens.motion.pressOpacity,
                  ),
                },
              ]}
            >
              <Ionicons name="close-outline" size={18} color={tokens.color.icon} />
            </Pressable>
          </View>

          {title ? (
            <Text style={typeStyle(tokens, 'bodyMuted')} numberOfLines={1}>
              {title}
            </Text>
          ) : null}

          {loading ? <View accessibilityLiveRegion="polite" style={[styles.metaRow, { paddingVertical: tokens.space.md }]}>
            <ActivityIndicator size="small" color={tokens.color.textMuted} />
            <Text style={typeStyle(tokens, 'bodyMuted')}>{FEED_SHOP_COPY.loadingMerchants}</Text>
          </View> : <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: tokens.space.xs }}
          >
            {offers.map((offer, index) => {
              const cta = productPageOfferCta(offer);
              const availability = productPageAvailabilityLabel(offer);
              const freshness =
                offer.freshness === 'loading' || offer.freshness === 'live'
                  ? productPagePriceFreshnessLabel(offer.freshness)
                  : null;
              const offerPrice = productPagePriceLabel(offer);
              const metaBits = [availability, freshness].filter(Boolean);
              return (
                <Pressable
                  key={offer.id}
                  disabled={disabled}
                  onPress={() => void onOfferPress(offer.id)}
                  accessibilityRole="button"
                  accessibilityLabel={[offer.merchant ?? 'Merchant', offer.variant?.label, offerPrice].filter(Boolean).join(', ')}
                  style={({ pressed }) => [
                    styles.offerRow,
                    {
                      borderTopWidth: index === 0 ? StyleSheet.hairlineWidth : 0,
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderColor: tokens.color.divider,
                      paddingVertical: tokens.space.sm,
                      opacity: controlOpacity(
                        resolveControlPhase({ pressed }),
                        tokens.motion.pressOpacity,
                      ),
                    },
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={typeStyle(tokens, 'offerMerchant')} numberOfLines={1}>
                      {offer.merchant?.trim() || PRODUCT_PAGE_COPY.soldBy}
                    </Text>
                    {offer.variant ? <Text style={typeStyle(tokens, 'offerMeta')}>{offer.variant.label}</Text> : null}
                    {metaBits.length ? (
                      <View style={styles.metaRow}>
                        {offer.freshness === 'loading' ? (
                          <ActivityIndicator size="small" color={tokens.color.primary} />
                        ) : null}
                        <Text style={typeStyle(tokens, 'offerMeta')} numberOfLines={1}>
                          {metaBits.join(' · ')}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.offerTrailing}>
                    {offerPrice ? (
                      <Text style={typeStyle(tokens, 'offerPrice')}>{offerPrice}</Text>
                    ) : null}
                    {cta ? (
                      <Text style={typeStyle(tokens, 'cta')}>{`${cta} →`}</Text>
                    ) : (
                      <Ionicons name="chevron-forward-outline" size={16} color={tokens.color.textMuted} />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  offerTrailing: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
