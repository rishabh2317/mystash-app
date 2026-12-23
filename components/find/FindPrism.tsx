import React, { memo } from 'react';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_PRISM } from '@/src/theme/tokens';

// The origin stays on the sparkle, independent of banner height and text wrapping.
const violetEdge = 'M-174 72 C-85 78 -93 2 -8 1 C30 0 54 -22 92 -38';
const blueEdge = 'M-155 86 C-54 86 -60 18 -5 3 C43 -10 64 26 101 17';

export const FindPrism = memo(function FindPrism({ size }: { size: number }) {
  const { tokens } = useThemeMode();
  const light = FIND_PRISM[tokens.mode];
  const id = React.useId().replace(/[^a-z0-9]/gi, '');
  const paint = (key: string) => `url(#${id}${key})`;
  const scale = size / 108;
  return (
    <Svg accessible={false} width={300 * scale} height={160 * scale}
      viewBox="-150 -80 300 160" style={{position:'absolute'}}>
      <Defs>
        <RadialGradient id={id + 'bloom'} cx="50%" cy="50%" rx="48%" ry="28%">
          <Stop offset="0" stopColor={light.rose} stopOpacity={0.38} />
          <Stop offset="0.43" stopColor={light.violet} stopOpacity={0.29} />
          <Stop offset="1" stopColor={light.violet} stopOpacity={0} />
        </RadialGradient>
        {[
          { key:'violet', shade:light.violet, shine:light.rose },
          { key:'blue', shade:light.blue, shine:light.ice },
        ].map(({ key, shade, shine }) => (
          <LinearGradient key={key} id={id + key} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0.12" stopColor={shade} stopOpacity={0} />
            <Stop offset="0.4" stopColor={shade} stopOpacity={0.4} />
            <Stop offset="0.57" stopColor={shine} stopOpacity={0.78} />
            <Stop offset="0.65" stopColor={shine} stopOpacity={0.12} />
            <Stop offset="0.88" stopColor={shade} stopOpacity={0.82} />
            <Stop offset="1" stopColor={shade} stopOpacity={0} />
          </LinearGradient>
        ))}
      </Defs>
      <Rect x={-150} y={-80} width={300} height={160} fill={paint('bloom')} />
      <Path d={violetEdge + ' Q41 6 -8 1 C-72 7 -61 92 -174 72Z'} fill={paint('violet')} opacity={0.21} />
      <Path d={blueEdge + ' Q60 56 -5 3 C-45 35 -46 110 -155 86Z'} fill={paint('blue')} opacity={0.26} />
      {[violetEdge, blueEdge].map((d, i) => (
        <React.Fragment key={d}>
          <Path d={d} stroke={paint(i ? 'blue' : 'violet')} strokeWidth={9} opacity={0.13} fill="none" />
          <Path d={d} stroke={paint(i ? 'blue' : 'violet')} strokeWidth={1} opacity={0.54} fill="none" />
        </React.Fragment>
      ))}
    </Svg>
  );
});
