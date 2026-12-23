import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { CREATOR_PAGE_COLORS, mediaScrimGradient, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';

export const COFFEE_RUN = require('../../assets/images/creator-coffee-run.webp');
export const SAMPLE_ITEMS = [
  {
    id: 'bag',
    name: 'Green shoulder bag',
    category: 'Bag',
    shops: ['Myntra', 'Amazon', 'Flipkart'],
  },
  {
    id: 'audio',
    name: 'Silver headphones',
    category: 'Audio',
    shops: ['Amazon', 'Flipkart'],
  },
] as const;
export type SampleTag = (typeof SAMPLE_ITEMS)[number]['id'];

export function CreatorSampleHero({ onSelect }: { onSelect(tag: SampleTag | null): void }) {
  const t = useThemeTokens();
  const { height } = useWindowDimensions();
  const c = PRIMARY_ACTION_COLORS[t.mode];
  const scrim = mediaScrimGradient();
  return (
    <View
      style={{
        height: Math.max(218, Math.min(358, height * 0.37)),
        overflow: 'hidden',
        borderRadius: t.radius.xl,
      }}
    >
      <Image
        source={COFFEE_RUN}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition={{ left: '50%', top: '54%' }}
        accessible
        accessibilityLabel="Green shoulder bag and silver headphones on a café table"
      />
      <LinearGradient
        pointerEvents="none"
        colors={scrim.colors}
        locations={scrim.locations}
        style={StyleSheet.absoluteFill}
      />
      {SAMPLE_ITEMS.map(({ id, name }) => (
        <Pressable
          key={id}
          onPress={() => onSelect(id)}
          accessibilityRole="button"
          accessibilityLabel={'Explore ' + name}
          style={[
            {
              position: 'absolute',
              width: 46,
              height: 46,
              alignItems: 'center',
              justifyContent: 'center',
            },
            id === 'bag' ? { left: '32%', top: '48%' } : { right: '14%', top: '66%' },
          ]}
        >
          <View
            pointerEvents="none"
            style={{ position: 'absolute', width: 41, height: 41, borderRadius: t.radius.pill,
              backgroundColor: CREATOR_PAGE_COLORS[t.mode].avatar, opacity: 0.4 }}
          />
          <View
            style={{
              width: 31,
              height: 31,
              borderRadius: t.radius.pill,
              backgroundColor: c.tint,
              borderColor: t.immersive.text,
              borderWidth: 2,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="add" size={ICON.inline} color={c.ink} />
          </View>
        </Pressable>
      ))}
      <Text
        style={[
          typeStyle(t, 'tileTitle'),
          { position: 'absolute', bottom: t.space.md, left: t.space.sm, color: t.immersive.text },
        ]}
      >
        The coffee run
      </Text>
      <Pressable
        onPress={() => onSelect(null)}
        accessibilityRole="button"
        accessibilityLabel="2 tagged items"
        style={{
          position: 'absolute',
          top: t.space.xs,
          right: t.space.sm,
          minHeight: 44,
          paddingHorizontal: t.space.sm,
          borderRadius: t.radius.md,
          backgroundColor: c.fill,
          flexDirection: 'row',
          gap: t.space.xs,
          alignItems: 'center',
        }}
      >
        <Ionicons name="pricetag-outline" size={ICON.compact} color={c.onFill} />
        <Text style={[typeStyle(t, 'tileTitle'), { color: c.onFill }]}>2 tagged items</Text>
      </Pressable>
    </View>
  );
}

export function SampleThumbnail({ tag }: { tag: SampleTag }) {
  const t = useThemeTokens();
  // Reproduce the prototype's background-size / position with the original portrait photograph.
  const width = 48 * (tag === 'bag' ? 2.6 : 2.3);
  const height = (width * 1050) / 840;
  return (
    <View style={{ width: 48, height: 48, borderRadius: t.radius.sm, overflow: 'hidden' }}>
      <Image
        source={COFFEE_RUN}
        style={{
          width,
          height,
          left: (48 - width) * (tag === 'bag' ? 0.36 : 1),
          top: (48 - height) * (tag === 'bag' ? 0.41 : 0.94),
        }}
      />
    </View>
  );
}
