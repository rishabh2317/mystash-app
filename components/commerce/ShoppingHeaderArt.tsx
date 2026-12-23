import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useThemeMode } from '@/contexts/ThemeContext';
import { MY_STASH_GLASS, PUBLIC_STASH_GLASS } from '@/src/theme/tokens';

// The light spans the sheet. The bag keeps its proportions as the header grows.
export const ShoppingHeaderArt = React.memo(function ShoppingHeaderArt() {
  const { tokens } = useThemeMode();
  const glass = MY_STASH_GLASS[tokens.mode];
  const { sky, lilac, edge } = PUBLIC_STASH_GLASS[tokens.mode];
  return (
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox="0 0 400 100" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="shopLight" cx="84%" cy="0%" rx="58%" ry="98%">
            <Stop offset="0" stopColor={sky} stopOpacity={0.68} />
            <Stop offset="0.52" stopColor={lilac} stopOpacity={0.39} />
            <Stop offset="1" stopColor={lilac} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="shopSilk" x1="0%" y1="0%" x2="100%" y2="15%">
            <Stop offset="0" stopColor={glass.glint} stopOpacity={0} />
            <Stop offset="0.5" stopColor={glass.glint} stopOpacity={glass.reflection} />
            <Stop offset="1" stopColor={lilac} stopOpacity={0.36} />
          </LinearGradient>
        </Defs>
        <Rect width="400" height="100" fill="url(#shopLight)" />
        <Path d="M110 0 Q226 75 406 0 L406 63 Q290 76 110 0" fill="url(#shopSilk)" />
        <Path d="M135 0 Q270 80 410 10" stroke="url(#shopSilk)" strokeWidth="1.2" fill="none" />
      </Svg>
      <Svg width={144} height={88} viewBox="0 0 144 88" style={styles.mark}>
        <Defs>
          <LinearGradient id="shopBag" x1="10%" y1="0%" x2="75%" y2="100%">
            <Stop offset="0" stopColor={glass.glint} stopOpacity={glass.reflection} />
            <Stop offset="0.65" stopColor={lilac} stopOpacity={0.16} />
            <Stop offset="1" stopColor={sky} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <G transform="rotate(14 72 48)" opacity={0.76}>
          <Path d="M49 33 V24 A18 18 0 0 1 85 24 V33" stroke={edge} strokeWidth={4} fill="none" />
          <Path d="M34 26 Q35 20 42 20 H93 Q99 20 100 27 L108 78 Q109 84 101 84 H32 Q24 84 26 76 Z"
            fill="url(#shopBag)" stroke="url(#shopBag)" strokeWidth={1.5} />
          <Path d="M59 20 H75 V45 L67 39 L59 45 Z" fill={edge} opacity={0.72} />
        </G>
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  mark: { position: 'absolute', right: 0, top: 0 },
});
