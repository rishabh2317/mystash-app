import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { TactileFilterChip } from '@/components/ui/TactileFilterChip';
import { FIND_ACTION_INK, FIND_ACTION_TINT } from '@/src/theme/tokens';

const glassPalette = {
  titanium: { wash: ['#CCB5F3A6', '#ECE1FB99', '#BDDFF166'], shine: '#FFFFFFCC' },
  nebula: { wash: ['#8462BC70', '#66538988', '#507C9E60'], shine: '#F2E5FF80' },
} as const;

type Props = {
  highlightRequest: number;
  onPaste: () => void;
  onGallery: () => void;
  onCamera: () => void;
  imagesAvailable: boolean;
  busy: boolean;
};

export function FindCaptureActions({ highlightRequest, onPaste, onGallery, onCamera, imagesAvailable, busy }: Props) {
  const { tokens } = useThemeMode();
  const { color, space } = tokens;
  const glass = glassPalette[tokens.mode];
  const reducedMotion = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  const lastRequest = useRef(highlightRequest);
  useEffect(() => {
    progress.setValue(0);
    if (highlightRequest === lastRequest.current) return;
    lastRequest.current = highlightRequest;
    if (busy) return;
    const animation = Animated.timing(progress, {
      toValue: 1, duration: reducedMotion ? 950 : 820, easing: Easing.linear,
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [highlightRequest, busy, progress, reducedMotion]);
  const actions = [
    { title: 'Paste URL', icon: 'link-outline', label: 'Paste a URL to Find', enabled: true, onPress: onPaste },
    { title: 'Gallery', icon: 'image-outline', label: 'Choose a screenshot or photo to Find', enabled: imagesAvailable, onPress: onGallery },
    { title: 'Camera', icon: 'camera-outline', label: 'Take a photo to Find', enabled: imagesAvailable, onPress: onCamera },
  ] as const;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: space.xs }}>
      {actions.map((action, index) => {
        const disabled = !action.enabled || busy;
        const start = reducedMotion ? 0 : index * 0.25;
        const phase = progress.interpolate({
          inputRange: [start, reducedMotion ? 1 : start + 0.5], outputRange: [0, 1], extrapolate: 'clamp',
        });
        const envelope = phase.interpolate({inputRange:[0, 0.28, 0.60, 1], outputRange:[0, 1, 1, 0]});
        const lift = phase.interpolate({inputRange:[0, 0.25, 0.45, 0.67, 1], outputRange:[0, -2, -4, -2, 0]});
        return (
          <TactileFilterChip shape="tile" faceTint={FIND_ACTION_TINT[tokens.mode]} key={action.title} accessibilityRole="button" accessibilityLabel={action.label}
            disabled={disabled} onPress={action.onPress}
            accessibilityHint={!action.enabled ? 'Requires image capture support' : undefined}
            containerStyle={{flex:1,minWidth:0}} contentStyle={{minHeight:84,alignItems:'center',justifyContent:'center',
              gap:space.xxs,paddingHorizontal:space.xxs,paddingVertical:space.sm}}>
            {!disabled && <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
              style={[styles.glass, {borderRadius:tokens.radius.lg, opacity:envelope}]}>
              <LinearGradient colors={glass.wash} start={{x:0,y:0}} end={{x:1,y:1}} style={StyleSheet.absoluteFill}/>
              {!reducedMotion && (
                <Animated.View style={[styles.sheen, {transform:[
                  {translateX:phase.interpolate({inputRange:[0,1],outputRange:[-44,160]})}, {rotate:'17deg'},
                ]}]}>
                  <LinearGradient colors={['transparent',glass.shine,'transparent']} start={{x:0,y:0}} end={{x:1,y:0}} style={StyleSheet.absoluteFill}/>
                </Animated.View>
              )}
            </Animated.View>}
            <Animated.View style={{transform:[{translateY:disabled || reducedMotion ? 0 : lift}]}}>
              <Ionicons accessible={false} name={action.icon} size={26} color={action.enabled ? FIND_ACTION_INK[tokens.mode] : color.textMuted} />
            </Animated.View>
            <Text style={[typeStyle(tokens, 'tileTitle'), { alignSelf: 'stretch', textAlign: 'center' }]}>
              {action.title}
            </Text>
          </TactileFilterChip>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  glass: {...StyleSheet.absoluteFillObject, overflow:'hidden'},
  sheen: {position:'absolute', top:-20, bottom:-20, left:0, width:40},
});
