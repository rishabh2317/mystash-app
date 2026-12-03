import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { useThemeMode } from '@/contexts/ThemeContext';
import { FILTER_CHIP_DEPTH, stashFilterChipChrome } from '@/src/theme/tokens';
import { usePrefersReducedMotion } from '@/src/ui/usePrefersReducedMotion';

type Props = {
  selected: boolean;
  onPress: React.ComponentProps<typeof Pressable>['onPress'];
  children: React.ReactNode;
  disabled?: boolean;
  accessibilityRole?: React.ComponentProps<typeof Pressable>['accessibilityRole'];
  accessibilityLabel?: string;
  accessibilityState?: React.ComponentProps<typeof Pressable>['accessibilityState'];
  onLayout?: React.ComponentProps<typeof View>['onLayout'];
  containerStyle?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
};

/** One tactile surface for equal-width groups and horizontal filter rails. */
export function TactileFilterChip({ selected, onPress, children, disabled, accessibilityRole = 'button', accessibilityLabel,
  accessibilityState, onLayout, containerStyle, contentStyle }: Props) {
  const { tokens } = useThemeMode();
  const reduceMotion = usePrefersReducedMotion();
  const [pressed, setPressed] = useState(false);
  const depth = FILTER_CHIP_DEPTH[tokens.mode];
  const motion = useRef(new Animated.Value(selected ? 1 : 0)).current;

  const depressed = selected || pressed;
  useEffect(() => {
    motion.stopAnimation();
    if (reduceMotion) {
      motion.setValue(0);
      return;
    }
    Animated.timing(motion, { toValue: depressed ? 1 : 0, duration: 110,
      easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [motion, depressed, reduceMotion]);

  const rims = depressed ? depth.pressedRims : depth.raisedRims;
  // A deeper top bevel makes the pressed face look inset. At rest the bevel
  // sits along the lower lip. Fixed insets keep wide chips as flat as short ones.
  const inset = (layer: number): ViewStyle => ({
    position: 'absolute', borderRadius: tokens.radius.pill,
    left: layer * 0.5, right: layer * 0.5,
    top: layer * (depressed ? 0.85 : 0.35),
    bottom: layer * (depressed ? 0.45 : 0.6),
  });
  return <Animated.View onLayout={onLayout} style={[containerStyle, stashFilterChipChrome(tokens, depressed), {
    opacity: disabled ? 0.55 : 1,
    transform: [{ translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [0, 0.75] }) }],
  }]}>
      <Pressable disabled={disabled} onPress={onPress} accessibilityRole={accessibilityRole}
        accessibilityLabel={accessibilityLabel} accessibilityState={{ ...accessibilityState, selected, disabled }}
        onPressIn={() => setPressed(true)} onPressOut={() => setPressed(false)}
        style={[{ flexGrow: 1, borderRadius: tokens.radius.pill, overflow: 'hidden' }, contentStyle]}>
        <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
          {rims.map((colors, layer) => <LinearGradient key={layer} colors={colors} style={inset(layer)} />)}
          <View style={[inset(rims.length), { backgroundColor: depressed ? depth.pressed : depth.raised }]} />
        </View>
        {children}
      </Pressable>
  </Animated.View>;
}
