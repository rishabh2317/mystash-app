import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useThemeMode } from '@/contexts/ThemeContext';
import { STASH_SMOKE as glass } from '@/src/theme/tokens';

// Broad, spaced reflections taper into the clear area behind the title.
const reflections = [0.24, 0.55, 0.86, 1, 0.82, 0.54, 0.26];

export const MyStashGlass = React.memo(function MyStashGlass() {
  const { mode } = useThemeMode();
  const light = mode === 'titanium';
  const id = React.useId().replace(/[^a-z0-9]/gi, '');
  const fill = (key: string) => `url(#${id}${key})`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox="0 0 400 240" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id + 'base'} x1="8%" y1="30%" x2="100%" y2="8%">
            <Stop offset="0" stopColor={glass.pearl} />
            <Stop offset="0.42" stopColor={glass.base} />
            <Stop offset="0.72" stopColor={glass.violet} />
            <Stop offset="1" stopColor={glass.iris} />
          </LinearGradient>
          <RadialGradient id={id + 'warm'} cx="56%" cy="-4%" rx="33%" ry="44%">
            <Stop offset="0" stopColor={glass.bloom} stopOpacity={light ? 0.46 : 0.32} />
            <Stop offset="1" stopColor={glass.bloom} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={id + 'cool'} cx="93%" cy="23%" rx="38%" ry="62%">
            <Stop offset="0" stopColor={glass.sky} stopOpacity={light ? 0.64 : 0.48} />
            <Stop offset="1" stopColor={glass.sky} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id={id + 'facet'} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0" stopColor={glass.frost} stopOpacity={0} />
            <Stop offset="0.76" stopColor={glass.frost} stopOpacity={0.12} />
            <Stop offset="0.93" stopColor={glass.glint} stopOpacity={0.21} />
            <Stop offset="1" stopColor={glass.glint} stopOpacity={0} />
          </LinearGradient>
          <LinearGradient id={id + 'mist'} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0" stopColor={glass.base} stopOpacity={0} />
            <Stop offset="0.35" stopColor={glass.base} stopOpacity={0.32} />
            <Stop offset="0.65" stopColor={glass.base} stopOpacity={0.87} />
            <Stop offset="1" stopColor={glass.base} />
          </LinearGradient>
        </Defs>
        <Rect width={400} height={240} fill={fill('base')} />
        <Rect width={400} height={240} fill={fill('warm')} />
        <Rect width={400} height={240} fill={fill('cool')} />
        <G transform="skewX(-18)" opacity={light ? 0.86 : 0.65}>
          {reflections.map((intensity, index) => (
            <Rect key={index} x={166 + index * 40} width={32} height={240}
              fill={fill('facet')} fillOpacity={intensity} />
          ))}
        </G>
        <Rect width={400} height={240} fill={fill('mist')} />
      </Svg>
    </View>
  );
});
