import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useThemeMode } from '@/contexts/ThemeContext';
import { STASH_HEADER } from '@/src/theme/tokens';

// Find's fixed title and scrolling banner show adjoining slices of one light.
const viewBoxes = {
  full: '0 0 400 160',
  title: '0 0 400 64',
  banner: '0 64 400 96',
};

export function HeaderGlow({slice = 'full', wide = false}: {slice?: keyof typeof viewBoxes; wide?: boolean}) {
  const {tokens} = useThemeMode();
  const color = STASH_HEADER[tokens.mode].glow;
  const id = `headerGlow-${slice}${wide ? '-wide' : ''}`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%"
        viewBox={viewBoxes[slice]} preserveAspectRatio="none">
        <Defs>
          <RadialGradient id={id} cx="100%" cy="12%" rx={wide ? '80%' : '53%'} ry={wide ? '125%' : '90%'}>
            <Stop offset="0" stopColor={color} stopOpacity={0.2} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="400" height="160" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
