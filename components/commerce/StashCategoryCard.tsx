import { Image } from 'expo-image';
import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { CARD_NAME_PROPS, PRODUCT_CARD_LAYOUT, gridCardLayout } from '@/src/ui/productCardLayout';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { raisedCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { CATALOG_IMAGE_PLACEHOLDER } from '@/src/types/catalogProduct';
import type { StashCategoryCardModel } from '@/src/ui/bag';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';

type CategorySummary = Pick<StashCategoryCardModel, 'key' | 'title' | 'count' | 'previewUrls'>;
type Props<T extends CategorySummary> = {
  category: T;
  onPress: (category: T) => void;
  placeholder?: 'product' | 'place';
  /**
   * Optional meta override. When omitted, shows product count only
   * (Stash home). Search maps CreatorProductShelf → this prop at the edge.
   */
  metaLabel?: string;
  adaptivePreview?: boolean;
  aspectRatio?: number;
  avatarUrl?: string | null;
};

/** Product and place collection previews share the grid card surface. */
export function StashCategoryCard<T extends CategorySummary>({ category, onPress, metaLabel: metaOverride, avatarUrl, adaptivePreview, aspectRatio, placeholder = 'product' }: Props<T>) {
  const { tokens } = useThemeMode();
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const slots = adaptivePreview
    ? [...new Set(category.previewUrls.filter((url): url is string =>
        !!url && /^https?:\/\//i.test(url) && url !== CATALOG_IMAGE_PLACEHOLDER && !failedImages.includes(url)))].slice(0, 4)
    : category.previewUrls;
  const gutter = adaptivePreview ? tokens.stroke.thin : PRODUCT_CARD_LAYOUT.collageGutter;
  const countLabel = category.count === 1 ? '1 product' : `${category.count} products`;
  const metaLabel = metaOverride ?? countLabel;
  const layout = gridCardLayout(tokens);
  const collageRadius = tokens.radius.lg;
  const innerRadius = Math.max(4, Math.round(collageRadius * 0.55));

  const cellStyle = (index: number) => {
    switch (index) {
      case 0:
        return {
          borderTopLeftRadius: collageRadius,
          borderTopRightRadius: innerRadius,
          borderBottomLeftRadius: innerRadius,
          borderBottomRightRadius: innerRadius,
        };
      case 1:
        return {
          borderTopLeftRadius: innerRadius,
          borderTopRightRadius: collageRadius,
          borderBottomLeftRadius: innerRadius,
          borderBottomRightRadius: innerRadius,
        };
      case 2:
        return {
          borderTopLeftRadius: innerRadius,
          borderTopRightRadius: innerRadius,
          borderBottomLeftRadius: collageRadius,
          borderBottomRightRadius: innerRadius,
        };
      default:
        return {
          borderTopLeftRadius: innerRadius,
          borderTopRightRadius: innerRadius,
          borderBottomLeftRadius: innerRadius,
          borderBottomRightRadius: collageRadius,
        };
    }
  };

  const renderCell = (index: number) => {
    const candidate = slots[index];
    const uri = candidate && !failedImages.includes(candidate) ? candidate : null;
    return (
      <View
        key={`${category.key}-${index}`}
        style={[
          styles.cell,
          {
            backgroundColor: adaptivePreview ? tokens.color.surfaceRaised : tokens.color.surfaceSubtle,
            ...(adaptivePreview ? {} : cellStyle(index)),
          },
        ]}
      >
        {!uri && (adaptivePreview || placeholder === 'place') ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons accessible={false} name={placeholder === 'place' ? 'location-outline' : 'bag-handle-outline'} size={18} color={tokens.color.textMuted} />
          </View>
        ) : <Image
          source={{ uri: uri && uri.startsWith('http') ? uri : CATALOG_IMAGE_PLACEHOLDER }}
          style={StyleSheet.absoluteFill}
          contentFit={adaptivePreview ? 'contain' : 'cover'}
          {...(adaptivePreview || placeholder === 'place' ? { accessible: false, cachePolicy: 'memory-disk' as const,
            onError: () => { if (uri) setFailedImages(previous => [...previous, uri]); } } : {})}
        />}
      </View>
    );
  };

  return (
    <Pressable
      onPress={() => onPress(category)}
      accessibilityRole="button"
      accessibilityLabel={`${category.title}, ${metaLabel}`}
      style={({ pressed }) => [
        styles.card,
        raisedCardChrome(tokens),
        {
          opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
        },
      ]}
    >
      <View
        style={[
          styles.collage,
          aspectRatio != null && { aspectRatio },
          layout.media,
          adaptivePreview && {backgroundColor:tokens.color.divider, borderBottomWidth:tokens.stroke.hairline, borderBottomColor:tokens.color.divider},
          { gap: gutter },
        ]}
      >
        {adaptivePreview && slots.length < 4 ? (
          <View style={[styles.row, {gap:gutter}]}>
            {renderCell(0)}
            {slots.length === 2 && renderCell(1)}
            {slots.length === 3 && (
              <View style={{flex:0.65, gap:gutter}}>
                {renderCell(1)}
                {renderCell(2)}
              </View>
            )}
          </View>
        ) : (
          <>
            <View style={[styles.row, {gap:gutter}]}>{renderCell(0)}{renderCell(1)}</View>
            <View style={[styles.row, {gap:gutter}]}>{renderCell(2)}{renderCell(3)}</View>
          </>
        )}
      </View>
      <View style={[styles.meta, layout.body, aspectRatio != null && { paddingTop: tokens.space.xs }, { paddingBottom: tokens.space.sm }]}>
        <View style={{flexDirection:'row',alignItems:'center',gap:tokens.space.xxs}}>
          {!!avatarUrl && <Image source={{uri:avatarUrl}} contentFit="cover"
            style={{width:20,height:20,borderRadius:tokens.radius.pill}}/>}
          <Text style={[typeStyle(tokens, 'gridCardTitle'), {flexShrink:1}]} {...CARD_NAME_PROPS}>
            {category.title}
          </Text>
        </View>
        <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1}>
          {metaLabel}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 0,
  },
  collage: {
    width: '100%',
    aspectRatio: PRODUCT_CARD_LAYOUT.relatedMediaAspect,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 0,
  },
  cell: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    overflow: 'hidden',
  },
  meta: {
    minWidth: 0,
  },
});
