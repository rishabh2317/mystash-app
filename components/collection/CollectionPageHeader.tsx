import { ICON } from '@/src/theme/controls';
import { useIsFocused } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { CollectionBanner } from './CollectionBanner';
import React, { useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { FIND_HEADER } from '@/src/theme/tokens';
import { collectionViewCountLabel, productCountLabel } from '@/src/ui/collectionSections';

import { ContextActions } from '@/components/chrome/ContextActions';
import { TopBar } from '@/components/chrome/TopBar';

type Summary = {
  scrollY: Animated.Value;
  heroHeight: number;
  title: string;
  poster?: string | null;
  creator: string | null;
  count: number;
  views: number;
};

function CollectionTitle({ summary, heading }: { summary: Summary; heading: string }) {
  const { tokens } = useThemeMode();
  const { scrollY, heroHeight, title, creator, count, poster } = summary;
  const [failed, setFailed] = useState<string | null>(null);
  const end = Math.max(1, heroHeight - tokens.space.xl);
  const inputRange = [end * 0.65, end];
  const fade = (outputRange: number[]) =>
    scrollY.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const countText = productCountLabel(count);
  const viewsText = collectionViewCountLabel(summary.views);
  const metaStyle = [typeStyle(tokens, 'tileMeta'), { color: FIND_HEADER.muted }];
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={[heading, title, creator, countText, viewsText].filter(Boolean).join(', ')}
      style={{ minHeight: 40, justifyContent: 'center' }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { justifyContent: 'center', opacity: fade([1, 0]) }]}>
        <Text numberOfLines={1} style={[typeStyle(tokens, 'chromeTitle'), { color: FIND_HEADER.text }]}>
          {heading}
        </Text>
      </Animated.View>
      <Animated.View
        style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs, opacity: fade([0, 1]) }}
      >
        <View
          style={{
            width: 32,
            height: 40,
            borderRadius: tokens.radius.sm,
            overflow: 'hidden',
            backgroundColor: FIND_HEADER.glass,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {poster && poster !== failed ? (
            <Image
              source={{ uri: poster }}
              contentFit="cover"
              recyclingKey={poster}
              style={StyleSheet.absoluteFill}
              onError={() => setFailed(poster)}
            />
          ) : (
            <Ionicons name="play" size={ICON.compact} color={FIND_HEADER.text} />
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={[typeStyle(tokens, 'tileTitle'), { color: FIND_HEADER.text }]}>
            {title}
          </Text>
          <View style={{ flexDirection: 'row' }}>
            {creator ? (
              <Text numberOfLines={1} style={[metaStyle, { flexShrink: 1 }]}>{`@${creator}`}</Text>
            ) : null}
            <Text numberOfLines={1} style={[metaStyle, { maxWidth: '100%' }]}>
              {`${creator ? ' · ' : ''}${countText} · ${viewsText}`}
            </Text>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

type Props = {
  summary?: Summary;
  /** Defaults to “Shop” — Collection title lives in the hero. */
  title?: string;
  isSaved?: boolean;
  savePending?: boolean;
  onSavePress?: () => void;
  onSharePress?: () => void;
};

/**
 * Collection chrome — Save + Share icon actions.
 * Page heading is “Shop”; the collection title lives in the hero.
 */
export function CollectionPageHeader({
  title = 'Shop',
  summary,
  isSaved = false,
  savePending = false,
  onSavePress,
  onSharePress,
}: Props) {
  const focused = useIsFocused();
  return (
    <CollectionBanner toolbar>
      {focused && <StatusBar style="light" />}
      <TopBar
        inline
        mode="immersive"
        title={title}
        titleContent={summary && <CollectionTitle summary={summary} heading={title} />}
        showBack
        showBag={false}
        backAccessibilityLabel="Back"
        trailing={
          <ContextActions
            immersive
            save={
              onSavePress
                ? { isSaved, pending: savePending, iconOnly: true, onPress: onSavePress }
                : undefined
            }
            share={
              onSharePress ? { onPress: onSharePress, accessibilityLabel: 'Share collection' } : undefined
            }
          />
        }
      />
    </CollectionBanner>
  );
}
