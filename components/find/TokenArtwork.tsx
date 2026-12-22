import React from 'react';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { FIND_HEADER as ink, PRIMARY_ACTION_COLORS, STASH_HEADER } from '@/src/theme/tokens';
import { useThemeTokens } from '@/src/theme/useThemeTokens';

/** Static, decorative rendering of the hexagon-plus token mark. */
export const TokenArtwork = React.memo(function TokenArtwork() {
  const t = useThemeTokens();
  const violet = PRIMARY_ACTION_COLORS[t.mode].fill;
  const blue = STASH_HEADER[t.mode].orbit;
  return (
    <Svg accessible={false} pointerEvents="none" width="100%" height="100%" viewBox="0 0 132 86">
      <Defs>
        <RadialGradient id="haze">
          <Stop offset="0" stopColor={ink.light} stopOpacity={0.65}/>
          <Stop offset="1" stopColor={ink.light} stopOpacity={0}/>
        </RadialGradient>
        <LinearGradient id="rim" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={ink.text}/>
          <Stop offset=".32" stopColor={ink.light}/>
          <Stop offset=".54" stopColor={ink.text}/>
          <Stop offset=".84" stopColor={blue}/>
          <Stop offset="1" stopColor={violet}/>
        </LinearGradient>
        <LinearGradient id="face" x1="0" y1="0" x2="0.7" y2="1">
          <Stop offset="0" stopColor={ink.accent}/>
          <Stop offset=".46" stopColor={ink.light}/>
          <Stop offset="1" stopColor={violet}/>
        </LinearGradient>
        <LinearGradient id="edge" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={blue}/>
          <Stop offset=".3" stopColor={violet}/>
          <Stop offset=".56" stopColor={ink.light}/>
          <Stop offset=".85" stopColor={violet}/>
          <Stop offset="1" stopColor={blue}/>
        </LinearGradient>
      </Defs>
      <Circle cx="68" cy="42" r="43" fill="url(#haze)"/>
      <Ellipse cx="68" cy="44" rx="64" ry="16" rotation={-20} origin="68,44" stroke={ink.accent} strokeOpacity={0.5} fill="none"/>
      <G transform="translate(66 41) rotate(16) scale(0.87 1)">
        <Circle cx="6" cy="2" r="31" fill="url(#edge)" stroke={ink.light} strokeWidth=".6"/>
        <Circle r="31" fill="url(#rim)"/>
        <Circle r="27" fill="url(#face)" stroke={violet} strokeWidth="1.3"/>
        <Circle r="25" fill="none" stroke={ink.text} strokeOpacity={0.47}/>
        <Path d="M0 -17 L15 -8.5 V8.5 L0 17 L-15 8.5 V-8.5 Z M0 -6 V6 M-6 0 H6"
          stroke={ink.text} strokeWidth="3.3" strokeLinejoin="round" strokeLinecap="round" fill="none"/>
      </G>
      <Path d="M22 73 Q48 70 88 53 Q116 41 126 27" fill="none" stroke="url(#rim)" strokeWidth="1.2"/>
      <Path d="M0 -8 Q1 -1 7 0 Q1 1 0 8 Q-1 1 -7 0 Q-1 -1 0 -8" transform="translate(101 15)" fill={ink.text}/>
      <Path d="M0 -6 Q1 -1 5 0 Q1 1 0 6 Q-1 1 -5 0 Q-1 -1 0 -6" transform="translate(27 41)" fill={blue}/>
      <Circle cx="106" cy="62" r="2" fill={ink.accent}/>
      <Circle cx="36" cy="16" r="1.4" fill={ink.text}/>
    </Svg>
  );
});
