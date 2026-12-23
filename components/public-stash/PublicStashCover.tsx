import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import Svg, { Path, Circle } from 'react-native-svg';

import { StashGlass } from './StashGlass';
import { ProductPhoto } from '@/components/commerce/ProductPhoto';
import { Text } from '@/components/ui/Text';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeMode } from '@/contexts/ThemeContext';
import { coverArtOrder, stashCoverImages, stashCountsLabel } from '@/src/public-stash/cover';
import type { StashPage } from '@/src/services/publicStashApi';
import { FIND_HEADER, PUBLIC_STASH_GLASS, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';

const ink = FIND_HEADER;
export const publicColumn = { maxWidth: 1100, width: '100%', alignSelf: 'center' } as const;

const travel = [
  require('@/assets/images/stash-cover/coast.webp'),
  require('@/assets/images/stash-cover/balloon.webp'),
  require('@/assets/images/stash-cover/lake.webp'),
  require('@/assets/images/stash-cover/cafe.webp'),
  require('@/assets/images/stash-cover/palace.webp'),
];
const products = [
  require('@/assets/images/stash-cover/bag.webp'),
  require('@/assets/images/stash-cover/camera.webp'),
  require('@/assets/images/stash-cover/headphones.webp'),
  require('@/assets/images/stash-cover/sneaker.webp'),
];

// Card centres use the same coordinate system as the route below.
const waypoints = [
  { x: 59, y: 49, angle: -10, size: 74 },
  { x: 178, y: 75, angle: 6, size: 78 },
  { x: 299, y: 48, angle: -7, size: 75 },
];
const spread = [
  { x: 51, y: 69, angle: -12, size: 88 },
  { x: 136, y: 61, angle: -5, size: 104 },
  { x: 224, y: 60, angle: 6, size: 102 },
  { x: 309, y: 69, angle: 13, size: 88 },
];

function Mosaic({ page, height }: { page: StashPage; height: number }) {
  const { tokens } = useThemeMode();
  const glass = PUBLIC_STASH_GLASS[tokens.mode];
  const places = page.tab === 'places';
  const images = stashCoverImages(page);
  const art = coverArtOrder(places ? travel : products, page.publicId);
  const points = places ? waypoints : spread;
  const scale = height / 132; // Fit the complete artwork inside the responsive cover.
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 360 * scale, height }}>
        {places && (
          <>
            <Svg width="100%" height="100%" viewBox="0 0 360 132" style={StyleSheet.absoluteFill}>
              <Path
                d="M-40 119 C5 125 23 58 59 49 S106 129 178 75 S223 -3 299 48 S337 105 406 82"
                fill="none"
                stroke={glass.route}
                strokeWidth={1.8}
                strokeDasharray="3 5"
                strokeLinecap="round"
              />
              <Circle cx={117} cy={89} r={8} stroke={ink.outline} fill={ink.glass} />
              <Circle cx={117} cy={89} r={3.5} fill={ink.unread} />
            </Svg>
            <Ionicons
              name="airplane"
              size={22 * scale}
              color={glass.ink}
              style={{
                position: 'absolute',
                left: 214 * scale,
                top: 12 * scale,
                transform: [{ rotate: '-30deg' }],
              }}
            />
          </>
        )}
        {points.map(({ x, y, angle, size }, index) => {
          // Keep the first published items in the foreground of the fan.
          const slot = places ? index : [2, 0, 1, 3][index];
          const uri = images[slot];
          const fallback = (
            <Image accessible={false} source={art[slot]} contentFit="cover" style={StyleSheet.absoluteFill} />
          );
          return (
            <View
              key={index}
              style={{
                position: 'absolute',
                left: (x - size / 2) * scale,
                top: (y - size / 2) * scale,
                width: size * scale,
                height: size * scale,
                transform: [{ rotate: `${angle}deg` }],
                zIndex: places ? 1 : 4 - slot,
                borderRadius: tokens.radius.md,
                padding: places ? 3 : 2,
                backgroundColor: ink.text,
                boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 10, color: glass.shadow }],
              }}
            >
              <View
                style={{
                  flex: 1,
                  overflow: 'hidden',
                  borderRadius: tokens.radius.md - (places ? 3 : 2),
                  backgroundColor: ink.muted,
                }}
              >
                {uri ? (
                  <ProductPhoto
                    identity={uri}
                    priority="high"
                    uri={uri}
                    cachePolicy="memory"
                    contentFit="cover"
                    accessible={false}
                    style={StyleSheet.absoluteFill}
                    fallback={fallback}
                  />
                ) : (
                  fallback
                )}
                <LinearGradient
                  colors={['transparent', ink.gradient[1]]}
                  style={[StyleSheet.absoluteFill, { opacity: 0.12 }]}
                />
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function PublicStashCover({ page, other }: { page: StashPage | null; other?: StashPage }) {
  const { tokens } = useThemeMode();
  const { width, height } = useWindowDimensions();
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const avatar = page?.curator.avatarUrl;
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  const size = width < 360 ? 64 : 76;
  const coverHeight = Math.min(162, width * 0.36, Math.max(96, height * 0.18));
  return (
    <View>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          borderBottomLeftRadius: tokens.radius.header,
          borderBottomRightRadius: tokens.radius.header,
          overflow: 'hidden',
        }}
      >
        <StashGlass />
        <View
          style={[
            publicColumn,
            {
              height: coverHeight + tokens.space.sm,
              paddingBottom: tokens.space.sm,
            },
          ]}
        >
          {page ? (
            <View style={{ flex: 1 }}>
              {[page, other].map(
                (entry, index) =>
                  entry && (
                    <View key={entry.tab} style={[StyleSheet.absoluteFill, { opacity: index === 0 ? 1 : 0 }]}>
                      <Mosaic page={entry} height={coverHeight} />
                    </View>
                  ),
              )}
            </View>
          ) : (
            <View style={{ flex: 1, backgroundColor: ink.glass, borderRadius: tokens.radius.md }} />
          )}
        </View>
      </View>
      <View
        style={[
          publicColumn,
          {
            flexDirection: 'row',
            gap: tokens.space.sm,
            paddingHorizontal: tokens.space.md,
            paddingBottom: tokens.space.xs,
          },
        ]}
      >
        <View
          style={[
            styles.center,
            {
              width: size,
              height: size,
              marginTop: -tokens.space.lg,
              overflow: 'hidden',
              borderRadius: tokens.radius.xl,
              borderWidth: tokens.space.xxs,
              borderColor: tokens.color.canvasSoft,
              backgroundColor: accent.tint,
            },
          ]}
        >
          {avatar && avatar !== failedAvatar ? (
            <Image
              source={{ uri: avatar }}
              cachePolicy="memory"
              recyclingKey={avatar}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              onError={() => setFailedAvatar(avatar)}
            />
          ) : (
            <Text style={[typeStyle(tokens, 'featuredTitle'), { color: accent.ink }]}>
              {page?.curator.username[0]?.toUpperCase()}
            </Text>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0, paddingTop: tokens.space.xs, gap: tokens.space.xxs }}>
          {page ? (
            <>
              <Text
                accessibilityRole="header"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                style={typeStyle(tokens, 'featuredTitle')}
              >
                @{page.curator.username}
              </Text>
              <Text style={typeStyle(tokens, 'caption')}>{stashCountsLabel(page.counts)}</Text>
            </>
          ) : (
            <>
              <SkeletonBlock height={tokens.lineHeight.display} width="70%" />
              <SkeletonBlock height={tokens.lineHeight.caption} width="40%" />
            </>
          )}
        </View>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({ center: { alignItems: 'center', justifyContent: 'center' } });
