import React, { memo } from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_HEADER, STASH_HEADER } from '@/src/theme/tokens';

const { light, text, accent } = FIND_HEADER;
const sparkle = 'M0 -14 C1.8 -4 3.5 -2 12 0 C3.5 2 1.8 4 0 14 C-1.8 4 -3.5 2 -12 0 C-3.5 -2 -1.8 -4 0 -14Z';
function Star({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <G transform={`translate(${x} ${y}) scale(${scale})`}>
      <Circle r={24} fill="url(#exploreAura)" />
      <Path d={sparkle} fill={text} />
    </G>
  );
}

export const ExploreArtwork = memo(function ExploreArtwork({ top, width }: { top: number; width: number }) {
  const { tokens } = useThemeMode();
  const { orbit, glow } = STASH_HEADER[tokens.mode];
  // Spread the original 208 dp star field without stretching the individual stars.
  const span = Math.min(240, width * 0.7);
  const spread = span / 208;

  return (
    <Svg accessible={false} width={span} height={96} viewBox={`0 0 ${span} 96`}
      style={{ position: 'absolute', right: 0, top: top - 22, opacity: 0.52 }}>
      <Defs>
        <RadialGradient id="exploreAura">
          <Stop offset="0" stopColor={accent} stopOpacity={0.54} />
          <Stop offset={0.4} stopColor={light} stopOpacity={0.24} />
          <Stop offset="1" stopColor={glow} stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id="exploreTrail" x1="0%" x2="100%" y1="0%" y2="0%">
          <Stop offset="0" stopColor={light} stopOpacity={0} />
          <Stop offset={0.48} stopColor={light} stopOpacity={0.6} />
          <Stop offset={0.74} stopColor={accent} />
          <Stop offset="1" stopColor={orbit} stopOpacity={0.18} />
        </LinearGradient>
      </Defs>
      <G transform={`scale(${spread} 1)`} stroke="url(#exploreTrail)" fill="none">
        <Path d="M4 57 C62 83 117 63 146 39 Q172 17 218 26" strokeWidth={5} opacity={0.14}/>
        <Path d="M4 57 C62 83 117 63 146 39 Q172 17 218 26"/>
        <Path d="M24 67 Q79 90 144 40 T230 27" opacity={0.34}/>
        <Path d="M31 56 L76 34 L106 50 L145 39 L174 61 L198 45 M106 50 L89 69" strokeWidth={0.8} opacity={0.8}/>
      </G>
      {[[145,39,1.05],[76,34,0.46],[174,61,0.51],[119,26,0.26]].map(([x,y,size]) => (
        <Star key={x} x={x * spread} y={y} scale={size}/>
      ))}
      {[[47,44],[106,50],[89,69],[198,45],[162,25],[129,67],[64,58]].map(([x,y]) =>
        <Circle key={x} cx={x * spread} cy={y} r={x===106 ? 2.3 : 1.2} fill={orbit}/>)}
    </Svg>
  );
});
