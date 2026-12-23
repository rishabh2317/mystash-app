import { METRICS } from '@/src/theme/tokens';
import { PRESS_MOTION } from '@/src/theme/controls';
import type { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { PlatformPressable } from '@react-navigation/elements';
import * as Haptics from 'expo-haptics';
import React, { createContext, useContext, useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

const TabTouch = createContext<Animated.Value | null>(null);

export function TabPill({ focused, tint }: { focused: boolean; tint: string }) {
  const touch = useContext(TabTouch);
  const scaleX = touch?.interpolate({inputRange:[0,1], outputRange:[1,PRESS_MOTION.tabWidth]}) ?? 1;
  const scaleY = touch?.interpolate({inputRange:[0,1], outputRange:[1,PRESS_MOTION.tabHeight]}) ?? 1;
  return <Animated.View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, {
    borderRadius:METRICS.radius.tabIndicator, backgroundColor:tint, opacity:focused ? 1 : touch ?? 0,
    transform:[{scaleX}, {scaleY}],
  }]}/>;
}

export function TabArtwork({ children, raised = false }: { children: React.ReactNode; raised?: boolean }) {
  const touch = useContext(TabTouch);
  const scale = touch?.interpolate({ inputRange: [0, 1], outputRange: [1, PRESS_MOTION.label] }) ?? 1;
  return (
    <Animated.View pointerEvents="none" style={[
      raised && StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', transform: [{ scale }] },
    ]}>
      {children}
    </Animated.View>
  );
}

export function HapticTab({ haptics = true, ...props }: BottomTabBarButtonProps & { haptics?: boolean }) {
  const touch = useRef(new Animated.Value(0)).current;
  const reducedMotion = useReducedMotion();
  const animation = useRef<Animated.CompositeAnimation | null>(null);
  useEffect(() => () => animation.current?.stop(), []);

  return (
    <TabTouch.Provider value={touch}>
      <PlatformPressable
        {...props}
        android_ripple={{color:'transparent'}}
        onPressIn={event => {
          if (haptics && Platform.OS === 'android') {
            void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Clock_Tick).catch(() => {});
          } else if (haptics && Platform.OS === 'ios') {
            void Haptics.selectionAsync().catch(() => {});
          }
          animation.current?.stop();
          touch.setValue(0);
          if (!reducedMotion) {
            const useNativeDriver = Platform.OS !== 'web';
            animation.current = Animated.sequence([
              Animated.timing(touch, {toValue:1, duration:PRESS_MOTION.downMs, easing:Easing.out(Easing.quad), useNativeDriver, isInteraction:false}),
              Animated.timing(touch, {toValue:0, duration:PRESS_MOTION.releaseMs, easing:Easing.inOut(Easing.quad), useNativeDriver, isInteraction:false}),
            ]);
            animation.current.start();
          }
          props.onPressIn?.(event);
        }}
      />
    </TabTouch.Provider>
  );
}
