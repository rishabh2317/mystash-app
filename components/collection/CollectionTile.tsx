import { MEDIA } from '@/src/theme/palettes';
import { PressFeedback } from '@/components/ui/PressFeedback';
import { ICON } from '@/src/theme/controls';
import { METRICS, RADII } from '@/src/theme/tokens';
import { useQualifiedExposure } from '@/src/analytics/hooks';
import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import type { CollectionViewModel } from '@/src/types/collection';
import { useThemeMode } from '@/contexts/ThemeContext';
import { IMMERSIVE_TOKENS, mediaScrimGradient, outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { formatEngagementCount } from '@/src/ui/formatEngagementCount';
import { personalCollectionTitle, personalProductCountLabel } from '@/src/ui/personalProfile';

/**
 * `tile` is the pre-existing thumbnail + metadata card (Search).
 * `public` is the public-profile grid card: same overlay language as
 * `creatorRail` (thumbnail + views + title on the media).
 * `creatorRail` is the portrait content card used by "More from this creator":
 * the creator's Reel is the subject, so copy sits on the media.
 */
export type CollectionTileVariant = 'tile' | 'creatorRail' | 'personal' | 'reel' | 'public';

type Props = {
  collection: CollectionViewModel;
  /** @deprecated Colors come from ThemeMode tokens. */
  isLight?: boolean;
  variant?: CollectionTileVariant;
  onPress: (collection: CollectionViewModel) => void;
  /** Public grid: save / unsave (same engagement path as reel save). */
  isSaved?: boolean;
  savePending?: boolean;
  onSavePress?: () => void;
  /** Public grid media box. Profile Collection/Saved uses Instagram 3:4. */
  aspectRatio?: number;
  /** Flush corners for an edge-to-edge profile grid. */
  flush?: boolean;
};

const PLAY_SIZE = 24;

export function CollectionTile({
  collection,
  variant = 'tile',
  onPress,
  isSaved = false,
  savePending = false,
  onSavePress,
  aspectRatio,
  flush = false,
}: Props) {
  const exposureRef=useQualifiedExposure('collection.impression','collection',collection.collectionId);
  const { tokens } = useThemeMode();
  const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null);
  useFocusEffect(useCallback(() => { setFailedThumbnail(null); }, []));
  const thumbnailKey = `${collection.collectionId}:${collection.heroThumbnailUrl ?? ''}`;
  const showThumbnail = Boolean(collection.heroThumbnailUrl && failedThumbnail !== thumbnailKey);
  const title = collection.title?.trim() || 'Untitled collection';
  const creatorLabel =
    collection.creator.displayName?.trim() ||
    (collection.creator.username ? `@${collection.creator.username}` : 'Creator');
  const views = Math.max(0, Math.floor(collection.counters?.views ?? 0));
  const productCount = Math.max(0, Math.floor(collection.productCount ?? 0));
  const productLabel = personalProductCountLabel(productCount);
  const a11yLabel = `${title} by ${creatorLabel}, ${productLabel}, ${views} view${views === 1 ? '' : 's'}`;

  const thumbnail = showThumbnail ? (
    <Image
      source={{ uri: collection.heroThumbnailUrl! }}
      recyclingKey={thumbnailKey}
      onError={() => setFailedThumbnail(thumbnailKey)}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
    />
  ) : (
    <View accessibilityLabel="Preview unavailable" style={[StyleSheet.absoluteFill, {
      backgroundColor: IMMERSIVE_TOKENS.surfaceSubtle, alignItems: 'center', justifyContent: 'center',
    }]}><Ionicons name="image-outline" size={ICON.navigation} color={IMMERSIVE_TOKENS.textMuted} /></View>
  );

  if (variant === 'public') {
    return (
      <Pressable
        ref={exposureRef}
        collapsable={false}
        onPress={() => onPress(collection)}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        style={({ pressed }) => [
          styles.portrait,
          aspectRatio != null ? { aspectRatio } : null,
          {
            borderRadius: flush ? 0 : tokens.radius.md,
            backgroundColor: IMMERSIVE_TOKENS.stage,
            borderWidth: flush ? 0 : StyleSheet.hairlineWidth,
            borderColor: tokens.color.border,
            overflow: 'hidden',
            opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
          },
        ]}
      >
        {thumbnail}
        <LinearGradient
          {...mediaScrimGradient()}
          style={[StyleSheet.absoluteFill, { top: '24%' }]}
          pointerEvents="none"
        />
        <View style={[styles.portraitChrome, { padding: tokens.space.xs }]}>
          <View
            style={[
              styles.viewsBadge,
              {
                backgroundColor: IMMERSIVE_TOKENS.controlStrong,
                borderRadius: tokens.radius.pill,
                paddingHorizontal: tokens.space.xxs,
                paddingVertical: 1,
                gap: METRICS.space.badgeInset,
              },
            ]}
          >
            <Ionicons name="eye-outline" size={12} color={IMMERSIVE_TOKENS.icon} />
            <Text
              style={[
                typeStyle(tokens, 'tileMeta'),
                { color: IMMERSIVE_TOKENS.text, fontSize: tokens.fontSize.micro },
              ]}
            >
              {formatEngagementCount(views)}
            </Text>
          </View>
          <View style={{ gap: tokens.space.xxs, minHeight: 0, flexShrink: 1 }}>
            <Text numberOfLines={1} style={[typeStyle(tokens, 'tileTitle'), {
              color: IMMERSIVE_TOKENS.text, flexShrink: 1,
            }]}>{personalCollectionTitle(collection)}</Text>
            <View style={[styles.portraitFooter, { gap: tokens.space.xxs }]}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}
                style={[typeStyle(tokens, 'tileMeta'), { flex: 1, color: IMMERSIVE_TOKENS.text }]}>
                {productLabel}
              </Text>
              {onSavePress ? (
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation?.();
                    onSavePress();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={isSaved ? 'Unsave collection' : 'Save collection'}
                  accessibilityState={{ selected: isSaved, busy: savePending }}
                  hitSlop={8}
                  style={[
                    styles.play,
                    {
                      borderRadius: tokens.radius.pill,
                      backgroundColor: IMMERSIVE_TOKENS.controlStrong,
                      opacity: savePending ? 0.7 : 1,
                    },
                  ]}
                >
                  {({ pressed }) => (
                    <PressFeedback pressed={pressed}>
                      <Ionicons
                        name={isSaved ? 'bookmark' : 'bookmark-outline'}
                        size={ICON.metadata}
                        color={IMMERSIVE_TOKENS.icon}
                      />
                    </PressFeedback>
                  )}
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      </Pressable>
    );
  }

  if (variant === 'personal') {
    return (
      <Pressable
        ref={exposureRef}
        collapsable={false}
        onPress={() => onPress(collection)}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        style={({ pressed }) => [
          styles.personalCard,
          {
            opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
            borderRadius: tokens.radius.lg,
            ...outlineCardChrome(tokens),
            borderWidth: StyleSheet.hairlineWidth,
          },
        ]}
      >
        <View
          style={[
            styles.personalThumb,
            {
              backgroundColor: tokens.color.surfaceSubtle,
              borderTopLeftRadius: tokens.radius.lg,
              borderTopRightRadius: tokens.radius.lg,
            },
          ]}
        >
          {thumbnail}
          <View
            style={[
              styles.countBadge,
              {
                top: tokens.space.xs,
                right: tokens.space.xs,
                backgroundColor: tokens.color.canvas,
                borderColor: tokens.semantic.border.subtle,
                borderWidth: StyleSheet.hairlineWidth,
                borderRadius: tokens.radius.pill,
                paddingHorizontal: tokens.space.xs,
                paddingVertical: tokens.space.xxs / 2,
              },
            ]}
          >
            <Text
              style={{
                color: tokens.color.text,
                fontSize: tokens.fontSize.micro,
                lineHeight: tokens.lineHeight.micro,
                fontWeight: tokens.fontWeight.bold,
              }}
            >
              {collection.productCount}
            </Text>
          </View>
        </View>
        <View style={{ paddingHorizontal: tokens.space.xs, paddingVertical: tokens.space.xxs, gap: METRICS.space.xxs }}>
          <Text
            style={typeStyle(tokens, 'cardTitleLarge')}
            numberOfLines={1}
          >
            {personalCollectionTitle(collection)}
          </Text>
          <Text
            style={{
              color: tokens.color.textMuted,
              fontSize: tokens.fontSize.caption,
              lineHeight: tokens.lineHeight.caption,
              fontWeight: tokens.fontWeight.semibold,
            }}
            numberOfLines={1}
          >
            {personalProductCountLabel(collection.productCount)}
          </Text>
        </View>
      </Pressable>
    );
  }

  if (variant === 'reel') {
    return (
      <Pressable
        ref={exposureRef}
        collapsable={false}
        onPress={() => onPress(collection)}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        style={({ pressed }) => [
          styles.personalCard,
          {
            gap: tokens.space.xs,
            opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
          },
        ]}
      >
        <View
          style={[
            styles.reelThumb,
            {
              borderRadius: tokens.radius.md,
              backgroundColor: IMMERSIVE_TOKENS.stage,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: tokens.color.border,
              overflow: 'hidden',
            },
          ]}
        >
          {thumbnail}
          <View
            style={[
              styles.reelBadge,
              {
                left: tokens.space.xs,
                bottom: tokens.space.xs,
                backgroundColor: IMMERSIVE_TOKENS.controlStrong,
                borderRadius: tokens.radius.pill,
                paddingHorizontal: tokens.space.xxs,
                paddingVertical: 1,
                gap: METRICS.space.badgeInset,
              },
            ]}
          >
            <Ionicons name="play-outline" size={12} color={IMMERSIVE_TOKENS.icon} />
            <Text
              style={[
                typeStyle(tokens, 'tileMeta'),
                { color: IMMERSIVE_TOKENS.text, fontSize: tokens.fontSize.micro },
              ]}
            >
              {formatEngagementCount(views)}
            </Text>
          </View>
        </View>
        <Text style={typeStyle(tokens, 'cardTitle')} numberOfLines={2}>
          {personalCollectionTitle(collection)}
        </Text>
      </Pressable>
    );
  }

  if (variant === 'creatorRail') {
    const inset = 6;
    return (
      <Pressable
        ref={exposureRef}
        collapsable={false}
        onPress={() => onPress(collection)}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        style={({ pressed }) => [
          styles.discoverCard,
          {
            ...outlineCardChrome(tokens),
            borderRadius: tokens.radius.lg,
            padding: inset,
            opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
          },
        ]}
      >
        <View
          style={[
            styles.discoverMedia,
            {
              borderRadius: tokens.radius.md,
              backgroundColor: tokens.color.surfaceSubtle,
            },
          ]}
        >
          {thumbnail}
          <View
            style={[
              styles.viewsBadge,
              {
                position: 'absolute',
                top: tokens.space.xs,
                left: tokens.space.xs,
                backgroundColor: IMMERSIVE_TOKENS.controlStrong,
                borderRadius: tokens.radius.pill,
                paddingHorizontal: tokens.space.xxs,
                paddingVertical: tokens.space.xxs / 2,
                gap: tokens.space.xxs / 2,
              },
            ]}
          >
            <Ionicons name="eye-outline" size={11} color={IMMERSIVE_TOKENS.icon} />
            <Text
              style={{
                color: IMMERSIVE_TOKENS.text,
                fontFamily: tokens.fontFamily.semibold,
                fontSize: tokens.fontSize.micro,
                lineHeight: tokens.lineHeight.micro,
              }}
            >
              {formatEngagementCount(views)}
            </Text>
          </View>
        </View>
        <View
          style={{
            paddingTop: tokens.space.xs,
            paddingHorizontal: METRICS.space.hair,
            gap: METRICS.space.hair,
          }}
        >
          <Text style={typeStyle(tokens, 'cardTitle')} numberOfLines={1}>
            {title}
          </Text>
          <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1}>
            {productLabel}
          </Text>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
        ref={exposureRef}
        collapsable={false}
      onPress={() => onPress(collection)}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      style={({ pressed }) => [
        styles.tile,
        {
          ...outlineCardChrome(tokens),
          opacity: pressed ? 0.92 : 1,
        },
      ]}
    >
      <View>
        {showThumbnail ? (
          <Image
            source={{ uri: collection.heroThumbnailUrl! }}
            recyclingKey={thumbnailKey}
            onError={() => setFailedThumbnail(thumbnailKey)}
            style={[styles.thumb, aspectRatio != null && {aspectRatio}]}
            contentFit="cover"
          />
        ) : (
          <View
            accessibilityLabel="Preview unavailable"
            style={[styles.thumb, aspectRatio != null && {aspectRatio}, { backgroundColor: tokens.color.canvasEnd, alignItems: 'center', justifyContent: 'center' }]}
          ><Ionicons name="image-outline" size={ICON.navigation} color={tokens.color.textMuted} /></View>
        )}
        <View style={styles.legacyBadge} accessibilityElementsHidden>
          <Ionicons name="eye-outline" size={12} color={MEDIA.badgeInk} />
          <Text style={styles.viewsText}>{formatEngagementCount(views)}</Text>
        </View>
      </View>
      <View style={styles.body}>
        <Text style={typeStyle(tokens, 'cardTitleLarge')} numberOfLines={2}>
          {title}
        </Text>
        <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1}>
          {creatorLabel}
        </Text>
        <Text style={typeStyle(tokens, 'tileMeta')}>
          {productLabel}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderRadius: RADII.card,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
  },
  thumb: {
    width: '100%',
    aspectRatio: 9 / 12,
    backgroundColor: MEDIA.thumbnail,
    borderTopLeftRadius: RADII.card,
    borderTopRightRadius: RADII.card,
  },
  legacyBadge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: METRICS.space.xxs,
    paddingHorizontal: METRICS.space.compactInset,
    paddingVertical: METRICS.space.badgeInset,
    borderRadius: RADII.thumbnail,
    backgroundColor: MEDIA.badge,
  },
  viewsText: {
    color: MEDIA.badgeInk,
    fontSize: METRICS.fontSize.micro,
    fontWeight: METRICS.fontWeight.bold,
  },
  body: {
    padding: METRICS.space.controlInset,
    gap: METRICS.space.hair,
  },
  portrait: {
    width: '100%',
    aspectRatio: 9 / 14,
    overflow: 'hidden',
    position: 'relative',
  },
  discoverCard: {
    width: '100%',
    borderWidth: StyleSheet.hairlineWidth,
  },
  discoverMedia: {
    width: '100%',
    aspectRatio: 9 / 14,
    overflow: 'hidden',
    position: 'relative',
  },
  portraitChrome: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
  },
  viewsBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
  },
  portraitFooter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  play: {
    width: PLAY_SIZE,
    height: PLAY_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personalCard: {
    gap: METRICS.space.compactInset,
  },
  personalThumb: {
    width: '100%',
    aspectRatio: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  reelThumb: {
    width: '100%',
    aspectRatio: 4 / 5,
    overflow: 'hidden',
    position: 'relative',
  },
  countBadge: {
    position: 'absolute',
  },
  reelBadge: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
  },
});
