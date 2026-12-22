import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useThemeMode } from '@/contexts/ThemeContext';
import { PUBLIC_STASH_GLASS } from '@/src/theme/tokens';

// Use adjacent slices so the pinned toolbar and expanded cover share a horizon.
export function StashGlass({ toolbar = false }: { toolbar?: boolean }) {
  const { tokens } = useThemeMode();
  const palette = PUBLIC_STASH_GLASS[tokens.mode];
  const prefix = React.useId().replace(/[^a-z0-9]/gi, '');
  const light = [
    { x: '5%', y: '98%', color: palette.blush },
    { x: '52%', y: '62%', color: palette.lilac },
    { x: '100%', y: '14%', color: palette.sky },
  ];
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: palette.base }]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={toolbar ? '0 0 400 100' : '0 100 400 160'}
        preserveAspectRatio="none"
      >
        <Defs>
          {light.map(({ x, y, color }, i) => (
            <RadialGradient key={i} id={prefix + i} cx={x} cy={y} rx="62%" ry="76%">
              <Stop offset="0" stopColor={color} stopOpacity={0.92} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </RadialGradient>
          ))}
          <LinearGradient id={prefix + 'veil'} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0" stopColor={tokens.immersive.text} stopOpacity={0.2} />
            <Stop offset="1" stopColor={tokens.immersive.text} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        {light.map((_, i) => (
          <Rect key={i} width={400} height={260} fill={`url(#${prefix + i})`} />
        ))}
        <Path
          d="M-20 42 Q180 181 420 27 V275 H-20 Z"
          fill={`url(#${prefix}veil)`}
          stroke={palette.edge}
          strokeWidth={0.6}
        />
        <Path
          d="M-20 201 Q160 318 420 133 V275 H-20 Z"
          fill={`url(#${prefix}veil)`}
          stroke={palette.edge}
          strokeWidth={0.8}
        />
      </Svg>
    </View>
  );
}
