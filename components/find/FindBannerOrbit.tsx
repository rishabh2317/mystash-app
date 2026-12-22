import { useIsFocused } from '@react-navigation/native';
import React, { useEffect } from 'react';
import { Image, type ImageSourcePropType } from 'react-native';
import Animated, {
  cancelAnimation, Easing, type SharedValue, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { usePrefersReducedMotion } from '@/src/ui/usePrefersReducedMotion';

import { FIND_HEADER } from '@/src/theme/tokens';
import { useThemeMode } from '@/contexts/ThemeContext';

const marks = [
  require('./find-mark-shorts.png'), require('./find-mark-reels.png'),
  require('./find-mark-google.png'), require('./find-mark-tiktok.png'),
];

function OrbitMark({ source, index, compact, radius, phase }: {
  source: ImageSourcePropType; index: number; compact: boolean; radius: number; phase: SharedValue<number>;
}) {
  const {tokens} = useThemeMode();
  const size = compact ? 10 : 16;
  const tile = compact ? 14 : 26;
  const motion = useAnimatedStyle(() => {
    const angle = (phase.value + index / 4 - 3 / 8) * 2 * Math.PI;
    return { transform: [{ translateX: radius * Math.cos(angle) }, { translateY: radius * Math.sin(angle) }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', width: tile, height: tile, alignItems:'center', justifyContent:'center',
      borderRadius:compact ? tokens.radius.sm : tokens.radius.md, backgroundColor:FIND_HEADER.markFill,
      borderWidth:tokens.stroke.thin, borderColor:FIND_HEADER.markEdge }, motion]}>
      <Image accessible={false} source={source} resizeMode="contain" style={{ width: size, height: size }} />
    </Animated.View>
  );
}

export function FindBannerOrbit({ compact, radius }: { compact: boolean; radius: number }) {
  const focused = useIsFocused();
  const reducedMotion = usePrefersReducedMotion();
  const phase = useSharedValue(0);
  useEffect(() => {
    phase.value = 0;
    if (!focused || reducedMotion) return;
    phase.value = withRepeat(withTiming(1, { duration: 36000, easing: Easing.linear }), -1);
    return () => cancelAnimation(phase);
  }, [focused, reducedMotion, phase]);

  return <>{marks.map((source, index) => (
    <OrbitMark key={index} source={source} index={index} compact={compact} radius={radius} phase={phase} />
  ))}</>;
}
