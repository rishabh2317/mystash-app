import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Animated, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { usePrefersReducedMotion } from '@/src/ui/usePrefersReducedMotion';
import { useThemeMode } from '@/contexts/ThemeContext';
import { PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { Text } from '@/components/ui/Text';
import { ExpandableText } from '@/components/ui/ExpandableText';
import { ProductHeroImage } from '@/components/commerce/ProductHeroImage';
import { CATALOG_IMAGE_PLACEHOLDER } from '@/src/types/catalogProduct';
import {
  productPhotoHeight,
  productFacts,
  type ProductFact,
  type ProductSummary,
} from '@/src/ui/productFacts';

export function ProductShowcase({
  page,
  observed,
  capture,
  save,
  children,
  onTitleEdge,
  scrollY,
  gutter,
}: React.PropsWithChildren<{
  page: ProductSummary;
  observed?: readonly ProductFact[];
  capture?: React.ReactNode;
  save?: React.ReactNode;
  scrollY: Animated.Value;
  gutter: number;
  onTitleEdge: (edge: number) => void;
}>) {
  const { tokens: t } = useThemeMode();
  const { height, width, fontScale } = useWindowDimensions();
  const accent = PRIMARY_ACTION_COLORS[t.mode];
  const images = Array.from(
    new Set(
      [page.heroImage, ...page.galleryImages].filter(
        (uri): uri is string => !!uri && uri !== CATALOG_IMAGE_PLACEHOLDER,
      ),
    ),
  );
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string>();
  const active = selected && images.includes(selected) ? selected : images[0];
  const rawBrand = page.brand?.trim();
  const brand = rawBrand && !/^(unknown|n\/a|null|undefined)$/i.test(rawBrand) ? rawBrand : null;
  const { facts, chips } = productFacts(page, observed);
  const description = page.description?.trim() === page.title.trim() ? null : page.description?.trim();
  const reduced = usePrefersReducedMotion();
  const size = productPhotoHeight(width, height, fontScale);
  const overlap = t.radius.sheet;
  // Move the photo more slowly than the curved surface covering it.
  const translateY = scrollY.interpolate({
    inputRange: [0, size],
    outputRange: [0, size * 0.65],
    extrapolate: 'clamp',
  });
  const [failed, setFailed] = useState<string>();
  const showPhoto = !!active && failed !== active;
  const hasImage = showPhoto || !!capture;
  return (
    <View style={{ marginHorizontal: -gutter }}>
      {hasImage && (
        <View style={{ height: size, overflow: 'hidden', backgroundColor: accent.onFill }}>
          <Animated.View style={{ height: size, transform: reduced ? undefined : [{ translateY }] }}>
            {showPhoto ? (
              <ProductHeroImage
                productId={page.productId}
                uri={active}
                gallery={images}
                alt={page.title}
                contentFit="contain"
                fallback={<FailedPhoto onFail={setFailed} uri={active} />}
                style={{ width: '100%', height: '100%', backgroundColor: accent.onFill }}
              />
            ) : (
              capture
            )}
          </Animated.View>
        </View>
      )}
      <View
        onLayout={({ nativeEvent: { layout } }) => onTitleEdge(hasImage ? layout.y - overlap : layout.height)}
        style={{
          marginTop: hasImage ? -overlap : 0,
          borderTopLeftRadius: overlap,
          borderTopRightRadius: overlap,
          backgroundColor: t.color.canvasSoft,
          paddingHorizontal: gutter,
          paddingTop: t.space.md,
          gap: t.space.xs,
        }}
      >
        {hasImage && (
          <View
            pointerEvents="none"
            style={{
              width: 32,
              height: 4,
              borderRadius: t.radius.pill,
              alignSelf: 'center',
              marginBottom: t.space.xs,
              backgroundColor: t.color.divider,
            }}
          />
        )}
        {brand || !hasImage || save ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
            {!hasImage && <Ionicons name="bag-handle-outline" color={accent.ink} size={ICON.toolbar} />}
            <Text
              numberOfLines={2}
              style={[
                typeStyle(t, 'identityBrand'),
                {
                  flex: 1,
                  color: accent.ink,
                  fontFamily: t.fontFamily.semibold,
                },
              ]}
            >
              {brand || (!hasImage ? 'Photo unavailable' : '')}
            </Text>
            {save}
          </View>
        ) : null}
        <ExpandableText
          accessibilityRole="header"
          text={page.title}
          collapsedLines={3}
          style={typeStyle(t, 'identityTitle')}
        />
        {!!chips.length && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs }}>
            {chips.map((value) => (
              <View
                key={value}
                style={{
                  maxWidth: '100%',
                  backgroundColor: accent.tint,
                  paddingHorizontal: t.space.sm,
                  paddingVertical: t.space.xs,
                  borderRadius: t.radius.md,
                }}
              >
                <Text style={[typeStyle(t, 'caption'), { color: accent.ink }]}>{value}</Text>
              </View>
            ))}
          </View>
        )}
        {children}
        {images.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: t.space.sm, flexGrow: 1, justifyContent: 'center' }}
          >
            {images.map((uri, i) => (
              <Pressable
                key={uri}
                onPress={() => setSelected(uri)}
                accessibilityRole="button"
                accessibilityLabel={`Product photo ${i + 1} of ${images.length}`}
                accessibilityState={{ selected: uri === active }}
                style={{
                  padding: t.space.xxs,
                  borderRadius: t.radius.md,
                  borderWidth: 1.5,
                  borderColor: uri === active ? accent.ink : t.color.divider,
                }}
              >
                <ProductHeroImage
                  uri={uri}
                  productId={page.productId + ':' + i}
                  alt=""
                  contentFit="contain"
                  style={{ width: 44, height: 44, borderRadius: t.radius.sm, backgroundColor: accent.onFill }}
                />
              </Pressable>
            ))}
          </ScrollView>
        )}
        {description ||
        (facts.length > 0 &&
          !(facts.length === 1 && facts[0].attribute === 'Category' && chips.length === 1)) ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setExpanded((v) => !v)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs, minHeight: 44 }}
            >
              <Text style={typeStyle(t, 'bodyMuted')}>Product details</Text>
              <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={ICON.chevron} color={t.color.textMuted} />
            </Pressable>
            {expanded ? (
              <View style={{ gap: t.space.xs, paddingBottom: t.space.sm }}>
                {facts.map(({ attribute, value }) => (
                  <View
                    key={attribute + ':' + value}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'flex-start',
                      gap: t.space.sm,
                      borderTopWidth: t.stroke.thin,
                      borderColor: t.color.divider,
                      paddingVertical: t.space.xs,
                    }}
                  >
                    <Text style={[typeStyle(t, 'caption'), { flex: 2 }]}>{attribute}</Text>
                    <Text style={[typeStyle(t, 'tileTitle'), { flex: 3, textAlign: 'right' }]}>{value}</Text>
                  </View>
                ))}
                {description ? <Text style={typeStyle(t, 'bodyMuted')}>{description}</Text> : null}
              </View>
            ) : null}
          </>
        ) : null}
      </View>
    </View>
  );
}
function FailedPhoto({ uri, onFail }: { uri: string; onFail: (uri: string) => void }) {
  React.useEffect(() => onFail(uri), [uri, onFail]);
  return null;
}
