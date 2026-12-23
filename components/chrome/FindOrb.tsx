import { BRAND_ART } from '@/src/theme/palettes';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect } from 'react';
import { Image, StyleSheet } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';

const sphereArtwork = require('@/components/find/mystash-find-sphere.png');
/** Visual only. The surrounding tab button owns taps and accessibility. */
export function FindOrb() {
  const { tokens } = useThemeMode();
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(reducedMotion ? 1 : 0.83);
  const entranceStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  useEffect(() => {
    scale.value = withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
  }, [scale]);
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.frame, entranceStyle]}>
      <Image accessible={false} resizeMode="contain" source={sphereArtwork} style={styles.artwork} />
      {/* Cover the small wordmark in the PNG so there is one readable label. */}
      <LinearGradient start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }}
        colors={BRAND_ART.orb}
        locations={[0, 0.2, 0.8, 1]} style={styles.wordmarkCover} />
      <Text accessible={false} numberOfLines={1} maxFontSizeMultiplier={1.25}
        style={[typeStyle(tokens, 'tileTitle'), styles.wordmark, {
          color: tokens.immersive.text, lineHeight: tokens.lineHeight.caption,
          transform: [{ translateY: -tokens.lineHeight.caption / 2 }],
        }]}>Find</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  frame: {
    position: 'absolute',
    bottom: -6,
    width: '134%',
    maxWidth: 96,
    aspectRatio: 1,
  },
  artwork: { width: '100%', height: '100%' },
  wordmarkCover: {
    position: 'absolute',
    top: '48%',
    left: '37%',
    width: '26%',
    height: '9%',
  },
  wordmark: {
    position: 'absolute',
    top: '52%',
    width: '100%',
    textAlign: 'center',
    textShadowColor: BRAND_ART.orbShadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});
