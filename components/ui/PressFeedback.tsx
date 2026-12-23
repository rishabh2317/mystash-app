import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useReducedMotion, withTiming } from 'react-native-reanimated';
import { PRESS_MOTION } from '@/src/theme/controls';

/** Animate the visual only. The parent retains its full hit area and owns the action. */
export function PressFeedback({ pressed, children, style, kind = 'icon' }: {
  pressed: boolean;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  kind?: 'icon' | 'label';
}) {
  const reducedMotion = useReducedMotion();
  const scale = pressed && !reducedMotion ? PRESS_MOTION[kind] : 1;
  const duration = pressed ? PRESS_MOTION.downMs : PRESS_MOTION.releaseMs;
  const feedback = useAnimatedStyle(() => ({
    transform: [{ scale: withTiming(scale, {
      duration, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System,
    }) }],
  }), [scale, duration]);
  return <Animated.View pointerEvents="none" style={[style, feedback]}>{children}</Animated.View>;
}
