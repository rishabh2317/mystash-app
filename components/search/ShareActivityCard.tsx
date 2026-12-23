import { ICON } from '@/src/theme/controls';
import { METRICS, RADII } from '@/src/theme/tokens';
import {useFailureNotice} from '@/src/ui/useFailureNotice';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter, type Href } from 'expo-router';
import React, { useState } from 'react';
import { ShareImportDetails } from './ShareImportDetails';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { appAlerts as Alert } from '@/src/ui/appAlert';

import { ProductCard } from '@/components/commerce/ProductCard';
import { useThemeMode } from '@/contexts/ThemeContext';
import type { ImportSharePrimaryProduct } from '@/src/services/importShareMap';
import { raisedCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { CATALOG_IMAGE_PLACEHOLDER } from '@/src/types/catalogProduct';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import {
  SHARE_ACTIVITY_COPY,
  shareActivityRelativeTime,
  shareActivityStateLabel,
  type ShareActivityView,
} from '@/src/ui/shareActivity';
import { productPagePath } from '@/src/ui/productPage';

type Props = {
  item: ShareActivityView;
  compact?: boolean;
  /** Expand/collapse inline — used by Your Activity and Your Shares. */
  expandable?: boolean;
  presentation?: 'default' | 'finds';
  onRetry?: (importId: string) => void | Promise<void>;
  onDelete?: (importId: string) => void | Promise<void>;
};

function platformIcon(kind: ShareActivityView['kind']): keyof typeof Ionicons.glyphMap {
  if (kind === 'instagram') return 'logo-instagram';
  if (kind === 'youtube') return 'logo-youtube';
  return 'link-outline';
}

function thinProduct(p: ImportSharePrimaryProduct): CatalogProductViewModel {
  return {
    id: p.productId,
    catalogProductId: p.productId,
    title: p.title,
    brand: null,
    merchant: null,
    heroImage: p.imageUrl ?? CATALOG_IMAGE_PLACEHOLDER,
    galleryImages: [],
    description: null,
    shortDescription: null,
    specifications: {},
    verificationStatus: 'UNRESOLVED',
    availability: null,
    price: null,
    currency: null,
    lastVerifiedAt: null,
    metadataCompleteness: null,
    category: null,
  };
}

/** Shared expandable activity/share card for Search Activity and Your Shares. */
export function ShareActivityCard({
  item,
  compact = false,
  expandable = true,
  presentation = 'default',
  onRetry,
  onDelete,
}: Props) {
  const { tokens, isLight } = useThemeMode();
  const {showFailure,notice:failureNotice}=useFailureNotice(item.importId);
  const refined = presentation === 'finds';
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const time = shareActivityRelativeTime(item.createdAt);
  const stateLabel = shareActivityStateLabel(item.userState);
  const failed = item.canRetry ?? item.userState === 'failed';
  const showBagLink =
    item.userState === 'products_found' ||
    item.userState === 'no_products' ||
    item.userState === 'processing' || item.productCount > 0;

  const confirmDelete = () => {
    Alert.alert('Delete share', 'Remove this share from your activity history?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          if (!onDelete) return;
          setBusy(true);
          void Promise.resolve(onDelete(item.importId)).catch(() => {
            showFailure('Couldn’t delete this share. Please try again.');
          }).finally(() => setBusy(false));
        },
      },
    ]);
  };

  return (
    <View
      style={[
        styles.wrap,
        {
          ...raisedCardChrome(tokens, 'grouped'),
          borderRadius: tokens.radius.lg,
        },
      ]}
    >
      {failureNotice}
      <Pressable
        onPress={() => {
          if (expandable) setExpanded((v) => !v);
        }}
        disabled={!expandable || busy}
        style={[styles.card, { paddingVertical: compact ? 10 : 12 }, refined && { padding: tokens.space.sm, gap: tokens.space.sm, minHeight: 48 }]}
        accessibilityRole="button"
        accessibilityState={expandable ? { expanded } : undefined}
        accessibilityLabel={`${item.title}. ${item.subtitle}`}
      >
        <View style={[styles.thumb, { backgroundColor: tokens.color.surfaceSubtle }, refined && { borderRadius: tokens.radius.sm }]}>
          {item.imageUrl ? (
            <Image source={{ uri: item.imageUrl }} style={styles.thumbImage} contentFit="cover" />
          ) : (
            <Ionicons name={platformIcon(item.kind)} size={ICON.card} color={tokens.color.textMuted} />
          )}
        </View>
        <View style={[styles.body, refined && { gap: tokens.space.xxs }]}>
          <Text
            style={typeStyle(tokens, 'cardTitle')}
            numberOfLines={1}
          >
            {item.title}
          </Text>
          <Text
            style={refined ? typeStyle(tokens, 'caption') : { color: tokens.color.textMuted, fontSize: METRICS.fontSize.caption, lineHeight: METRICS.lineHeight.caption }}
            numberOfLines={2}
          >
            {item.subtitle}
          </Text>
          <View style={styles.meta}>
            {(item.hasInFlight ?? item.userState === 'processing') ? (
              <ActivityIndicator size="small" color={tokens.color.accent} />
            ) : (
              <Text style={refined ? [typeStyle(tokens, 'tileMeta'), { fontFamily: tokens.fontFamily.semibold }] : { color: tokens.color.textMuted, fontSize: METRICS.fontSize.metadata, fontWeight: METRICS.fontWeight.semibold }}>
                {stateLabel}
              </Text>
            )}
            {time ? (
              <Text style={refined ? typeStyle(tokens, 'tileMeta') : { color: tokens.color.textMuted, fontSize: METRICS.fontSize.metadata }}>{time}</Text>
            ) : null}
          </View>
        </View>
        {expandable ? (
          <Ionicons
            name={expanded ? 'chevron-up-outline' : 'chevron-down-outline'}
            size={ICON.chevron}
            color={tokens.color.textMuted}
          />
        ) : null}
      </Pressable>

      {expandable && expanded ? (
        <View style={[styles.expanded, { borderTopColor: tokens.color.divider }, refined && { padding: tokens.space.sm, gap: tokens.space.md }]}>
          {process.env.EXPO_PUBLIC_NATIVE_SHARE_ENABLED === 'true' || process.env.EXPO_PUBLIC_SHARE_INTENT_ENABLED === 'true' || process.env.EXPO_PUBLIC_SHARE_SUGGESTIONS_ENABLED === 'true' ? <ShareImportDetails importId={item.importId} sourceUrl={item.sourceUrl} placeCount={item.placeCount} productCount={item.productCount} presentation={presentation} /> : null}
          {item.sourceUrl ? (
            <View style={styles.detailBlock}>
              <Text style={refined ? [typeStyle(tokens, 'tileMeta'), { fontFamily: tokens.fontFamily.semibold }] : [styles.detailLabel, { color: tokens.color.textMuted }]}>
                {SHARE_ACTIVITY_COPY.sourceLabel}
              </Text>
              <Text
                style={refined ? [typeStyle(tokens, 'caption'), { color: tokens.color.text }] : { color: tokens.color.text, fontSize: METRICS.fontSize.caption, lineHeight: METRICS.lineHeight.caption }}
                numberOfLines={3}
                selectable
              >
                {item.sourceUrl}
              </Text>
            </View>
          ) : null}
          <View style={styles.detailRow}>
            <Text style={refined ? [typeStyle(tokens, 'tileMeta'), { fontFamily: tokens.fontFamily.semibold }] : [styles.detailLabel, { color: tokens.color.textMuted }]}>
              {SHARE_ACTIVITY_COPY.sharedAt}
            </Text>
            <Text style={refined ? [typeStyle(tokens, 'caption'), { color: tokens.color.text }] : { color: tokens.color.text, fontSize: METRICS.fontSize.caption }}>
              {time || item.createdAt}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={refined ? [typeStyle(tokens, 'tileMeta'), { fontFamily: tokens.fontFamily.semibold }] : [styles.detailLabel, { color: tokens.color.textMuted }]}>
              {SHARE_ACTIVITY_COPY.stateLabel}
            </Text>
            <Text style={refined ? [typeStyle(tokens, 'caption'), { color: tokens.color.text, fontFamily: tokens.fontFamily.semibold }] : { color: tokens.color.text, fontSize: METRICS.fontSize.caption, fontWeight: METRICS.fontWeight.semibold }}>
              {stateLabel}
            </Text>
          </View>

          {item.userState === 'products_found' && item.products.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.productRail}
            >
              {item.products.map((product) => (
                <View key={product.productId} style={styles.productCell}>
                  <ProductCard
                    product={thinProduct(product)}
                    isLight={isLight}
                    variant="compact"
                    showIndexPrice
                    onPress={(p) => {
                      router.push(
                        productPagePath(p.id, {
                          contentSourceId: item.contentSourceId,
                          userImportId: item.importId,
                        }) as Href,
                      );
                    }}
                  />
                </View>
              ))}
            </ScrollView>
          ) : item.userState === 'no_products' ? (
            <Text style={refined ? typeStyle(tokens, 'caption') : { color: tokens.color.textMuted, fontSize: METRICS.fontSize.caption, lineHeight: METRICS.lineHeight.caption }}>
              {item.subtitle}
            </Text>
          ) : failed ? (
            <Text style={refined ? typeStyle(tokens, 'caption') : { color: tokens.color.textMuted, fontSize: METRICS.fontSize.caption, lineHeight: METRICS.lineHeight.caption }}>
              {SHARE_ACTIVITY_COPY.failed}
            </Text>
          ) : item.userState === 'processing' ? (
            <Text style={refined ? typeStyle(tokens, 'caption') : { color: tokens.color.textMuted, fontSize: METRICS.fontSize.caption, lineHeight: METRICS.lineHeight.caption }}>
              {item.subtitle}
            </Text>
          ) : null}

          {failed ? (
            <View style={styles.actionRow}>
              <Pressable
                onPress={() => {
                  if (!onRetry || busy) return;
                  setBusy(true);
                  void Promise.resolve(onRetry(item.importId)).catch(() => {
                    showFailure('Couldn’t retry. Your saved results are unchanged. Please try again.');
                  }).finally(() => setBusy(false));
                }}
                disabled={busy || !onRetry}
                style={[
                  styles.actionBtn,
                  { borderColor: tokens.color.border, backgroundColor: tokens.color.primarySurface }, refined && { minHeight: 48, borderRadius: tokens.radius.md },
                ]}
                accessibilityRole="button"
                accessibilityLabel={SHARE_ACTIVITY_COPY.retry}
              >
                <Text style={refined ? [typeStyle(tokens, 'cta'), { color: tokens.color.onPrimarySurface }] : { color: tokens.color.onPrimarySurface, fontWeight: METRICS.fontWeight.bold, fontSize: METRICS.fontSize.supporting }}>
                  {SHARE_ACTIVITY_COPY.retry}
                </Text>
              </Pressable>
              <Pressable
                onPress={confirmDelete}
                disabled={busy || !onDelete}
                style={[styles.actionBtn, { borderColor: tokens.color.border }, refined && { minHeight: 48, borderRadius: tokens.radius.md }]}
                accessibilityRole="button"
                accessibilityLabel={SHARE_ACTIVITY_COPY.delete}
              >
                <Text style={refined ? [typeStyle(tokens, 'cta'), { color: tokens.color.danger }] : { color: tokens.color.danger, fontWeight: METRICS.fontWeight.bold, fontSize: METRICS.fontSize.supporting }}>
                  {SHARE_ACTIVITY_COPY.delete}
                </Text>
              </Pressable>
            </View>
          ) : null}
          {showBagLink ? (
            <Pressable
              onPress={() => router.push('/cart' as Href)}
              style={[styles.bagLink, { borderColor: tokens.color.border }, refined && { minHeight: 48, borderRadius: tokens.radius.md }]}
              accessibilityRole="link"
              accessibilityLabel={SHARE_ACTIVITY_COPY.viewInBag}
            >
              <Text style={refined ? [typeStyle(tokens, 'cta'), { color: tokens.color.primary }] : { color: tokens.color.primary, fontSize: METRICS.fontSize.supporting, fontWeight: METRICS.fontWeight.bold }}>
                {SHARE_ACTIVITY_COPY.viewInBag}
              </Text>
              <Ionicons name="bag-handle-outline" size={ICON.compact} color={tokens.color.primary} />
            </Pressable>
          ) : null}
          {(item.placeCount ?? 0) > 0 ? (
            <Pressable
              onPress={() => router.push('/stash?segment=places' as Href)}
              style={[styles.bagLink, { borderColor: tokens.color.border }, refined && { minHeight: 48, borderRadius: tokens.radius.md }]}
              accessibilityRole="link"
              accessibilityLabel="View places"
            >
              <Text style={refined ? [typeStyle(tokens, 'cta'), { color: tokens.color.primary }] : { color: tokens.color.primary, fontSize: METRICS.fontSize.supporting, fontWeight: METRICS.fontWeight.bold }}>View places</Text>
              <Ionicons name="location-outline" size={ICON.compact} color={tokens.color.primary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: METRICS.space.sm,
    paddingHorizontal: METRICS.space.sm,
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: RADII.thumbnail,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImage: { width: '100%', height: '100%' },
  body: { flex: 1, gap: METRICS.space.hair },
  meta: { flexDirection: 'row', alignItems: 'center', gap: METRICS.space.xs, marginTop: METRICS.space.hair },
  expanded: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: METRICS.space.sm,
    paddingTop: METRICS.space.sm,
    paddingBottom: METRICS.space.sm,
    gap: METRICS.space.controlInset,
  },
  detailBlock: { gap: METRICS.space.xxs },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: METRICS.space.sm,
  },
  detailLabel: { fontSize: METRICS.fontSize.metadata, fontWeight: METRICS.fontWeight.semibold },
  productRail: { gap: METRICS.space.controlInset, paddingVertical: METRICS.space.xxs },
  productCell: { width: 140 },
  bagLink: {
    marginTop: METRICS.space.xxs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: METRICS.space.xs,
    paddingVertical: METRICS.space.controlInset,
    borderRadius: RADII.compact,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionRow: { flexDirection: 'row', gap: METRICS.space.controlInset, marginTop: METRICS.space.xxs },
  actionBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: METRICS.space.controlInset,
    borderRadius: RADII.compact,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
