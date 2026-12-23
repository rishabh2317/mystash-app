import React, { memo } from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useThemeMode } from '@/contexts/ThemeContext';
import { EXPLORE_SKY, FIND_HEADER } from '@/src/theme/tokens';

// Keep the crest above the input even at the narrowest header width.
const horizon = 'M0 111 Q152 14 310 64';
const star = 'M0 -12 C1 -3 2 -1 9 0 C2 1 1 3 0 12 C-1 3 -2 1 -9 0 C-2 -1 -1 -3 0 -12Z';
const stars = [[48, 46], [79, 68], [99, 32], [116, 55], [155, 39], [177, 20], [237, 34], [263, 42]];

export const ExploreArtwork = memo(function ExploreArtwork({ top, width }: { top: number; width: number }) {
  const { tokens } = useThemeMode();
  const sky = EXPLORE_SKY[tokens.mode];
  const id = React.useId().replace(/[^a-z0-9]/gi, '');
  const paint = (name: string) => `url(#${id}${name})`;
  const span = Math.min(344, width * 0.75);
  // Scale uniformly so stars stay sharp and the horizon stays round.
  return (
    <Svg accessible={false} width={span} height={span * 0.5} viewBox="0 0 280 140"
      style={{ position: 'absolute', right: 0, top: top + tokens.space.md - span * 40 / 280,
        opacity: tokens.mode === 'titanium' ? 0.52 : 0.44 }}>
      <Defs>
        <RadialGradient id={id + 'sky'} cx="70%" cy="45%" rx="64%" ry="45%">
          <Stop offset="0" stopColor={sky.dawn} stopOpacity={0.52} />
          <Stop offset="0.52" stopColor={sky.dusk} stopOpacity={0.33} />
          <Stop offset="1" stopColor={sky.dusk} stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id={id + 'sea'} cx="66%" cy="0%" rx="60%" ry="80%">
          <Stop offset="0" stopColor={sky.ocean} />
          <Stop offset="0.45" stopColor={sky.sky[2]} stopOpacity={0.94} />
          <Stop offset="1" stopColor={sky.sky[1]} stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id={id + 'rim'} x1="0%" y1="0%" x2="100%" y2="0%">
          <Stop offset="0" stopColor={sky.dusk} stopOpacity={0} />
          <Stop offset="0.34" stopColor={sky.dusk} />
          <Stop offset="0.66" stopColor={sky.ice} />
          <Stop offset="0.8" stopColor={sky.dawn} />
          <Stop offset="1" stopColor={sky.dawn} stopOpacity={0.1} />
        </LinearGradient>
        <RadialGradient id={id + 'halo'}>
          <Stop offset="0" stopColor={sky.ice} stopOpacity={0.9} />
          <Stop offset="0.32" stopColor={sky.dawn} stopOpacity={0.32} />
          <Stop offset="1" stopColor={sky.dawn} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={280} height={140} fill={paint('sky')} />
      <Path d={horizon + ' V140 H0Z'} fill={paint('sea')} />
      <G fill="none" stroke={paint('rim')}>
        <Path d={horizon} strokeWidth={12} opacity={0.09} />
        <Path d={horizon} strokeWidth={5} opacity={0.21} />
        <Path d={horizon} strokeWidth={1.3} />
        <Path d="M12 108 Q145 -1 306 62" strokeWidth={0.65} opacity={0.42} />
        <Path d="M34 100 Q157 26 308 70" strokeWidth={0.6} opacity={0.35} />
      </G>
      {stars.map(([x, y], i) => <Circle key={x} cx={x} cy={y} r={i % 3 ? 0.8 : 1.2}
        fill={FIND_HEADER.text} opacity={i % 2 ? 0.72 : 0.46} />)}
      <G transform="translate(205 40)">
        <Circle r={24} fill={paint('halo')} />
        <Path d={star} fill={FIND_HEADER.text} />
      </G>
      <Path transform="translate(132 42) scale(0.44)" d={star} fill={FIND_HEADER.accent} />
    </Svg>
  );
});
