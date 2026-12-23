import { BUTTON } from '@/src/theme/controls';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { useThemeMode } from '@/contexts/ThemeContext';
import { insetRadius, FILTER_CHIP_DEPTH, stashFilterChipChrome } from '@/src/theme/tokens';
import { usePrefersReducedMotion } from '@/src/ui/usePrefersReducedMotion';

type Props = {
  selected?: boolean;
  shape?: 'pill' | 'tile' | 'rectangle';
  faceTint?: string;
  onPress: React.ComponentProps<typeof Pressable>['onPress'];
  children: React.ReactNode;
  disabled?: boolean;
  accessibilityRole?: React.ComponentProps<typeof Pressable>['accessibilityRole'];
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: React.ComponentProps<typeof Pressable>['accessibilityState'];
  onLayout?: React.ComponentProps<typeof View>['onLayout'];
  containerStyle?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
};

/** One tactile surface for equal-width groups and horizontal filter rails. */
export function TactileFilterChip({ selected, shape = 'pill', faceTint, onPress, children, disabled, accessibilityRole = 'button', accessibilityLabel,
  accessibilityHint, accessibilityState, onLayout, containerStyle, contentStyle }: Props) {
  const { tokens } = useThemeMode();
  const reduceMotion = usePrefersReducedMotion();
  const [pressed, setPressed] = useState(false);
  const depth = FILTER_CHIP_DEPTH[tokens.mode];
  const motion = useRef(new Animated.Value(selected ? 1 : 0)).current;

  const depressed = Boolean(selected || pressed || accessibilityState?.busy);
  const radius = shape === 'rectangle' || shape === 'tile' ? tokens.radius.filter : tokens.radius.pill;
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
    position: 'absolute', borderRadius: insetRadius(radius, layer * 0.5),
    left: layer * 0.5, right: layer * 0.5,
    top: layer * (depressed ? 0.85 : 0.35),
    bottom: layer * (depressed ? 0.45 : 0.6),
  });
  // The touch area stays stationary while only the visible face animates.
  return <Pressable onLayout={onLayout} disabled={disabled} onPress={onPress} accessibilityRole={accessibilityRole}
    accessibilityHint={accessibilityHint} accessibilityLabel={accessibilityLabel}
    accessibilityState={{ ...accessibilityState, ...(selected === undefined ? {} : {selected}), disabled }}
    onPressIn={() => setPressed(true)} onPressOut={() => setPressed(false)}
    style={[containerStyle, { minHeight: BUTTON.touchTarget, minWidth: BUTTON.touchTarget, justifyContent: 'center' }]}>
    <Animated.View style={[stashFilterChipChrome(tokens, depressed), {
      borderRadius: radius, opacity: disabled ? 0.55 : 1,
      transform: [{ translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [0, 0.75] }) }],
    }]}>
      <View style={[{ minHeight: BUTTON.filter, borderRadius: radius, overflow: 'hidden' }, contentStyle]}>
        <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
          {rims.map((colors, layer) => <LinearGradient key={layer} colors={colors} style={inset(layer)} />)}
          <View style={[inset(rims.length), { backgroundColor: depressed ? depth.pressed : depth.raised }]} />
          {faceTint && <View style={[inset(rims.length), { backgroundColor: faceTint }]} />}
        </View>
        {children}
      </View>
    </Animated.View>
  </Pressable>;
}
