import { useIsFocused } from '@react-navigation/native';
import React, { useEffect } from 'react';
import { Image, type ImageSourcePropType } from 'react-native';
import Animated, {
  cancelAnimation, Easing, type SharedValue, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { usePrefersReducedMotion } from '@/src/ui/usePrefersReducedMotion';

const marks = [
  require('./find-mark-shorts.png'), require('./find-mark-reels.png'),
  require('./find-mark-google.png'), require('./find-mark-tiktok.png'),
];

function OrbitMark({ source, index, compact, phase }: {
  source: ImageSourcePropType; index: number; compact: boolean; phase: SharedValue<number>;
}) {
  const size = compact ? 10 : 20;
  const radius = compact ? 14 : 25;
  const motion = useAnimatedStyle(() => {
    const angle = (phase.value + index / 4 - 3 / 8) * 2 * Math.PI;
    return { transform: [{ translateX: radius * Math.cos(angle) }, { translateY: radius * Math.sin(angle) }] };
  });
  return (
    <Animated.View style={[{ position: 'absolute', width: size, height: size }, motion]}>
      <Image accessible={false} source={source} resizeMode="contain" style={{ width: size, height: size }} />
    </Animated.View>
  );
}

export function FindBannerOrbit({ compact }: { compact: boolean }) {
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
    <OrbitMark key={index} source={source} index={index} compact={compact} phase={phase} />
  ))}</>;
}
