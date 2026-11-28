import React from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';

const TITANIUM_CAPTURE_COLORS = {
  surface: '#FBF2EC',
  pressed: '#F4E6DE',
  border: '#DFCCC2',
  pressedBorder: '#BE9EAD',
  icon: '#69437E',
  shadow: '#57403D',
};

type Props = {
  onPaste: () => void;
  onGallery: () => void;
  onCamera: () => void;
  imagesAvailable: boolean;
  busy: boolean;
};

export function FindCaptureActions({ onPaste, onGallery, onCamera, imagesAvailable, busy }: Props) {
  const { tokens } = useThemeMode();
  const { color, space } = tokens;
  const colors = tokens.mode === 'titanium' ? TITANIUM_CAPTURE_COLORS : {
    surface: color.surface,
    pressed: color.surfaceRaised,
    border: color.border,
    pressedBorder: color.borderStrong,
    icon: color.accent,
    shadow: color.canvasSoft,
  };
  const actions = [
    { title: 'Paste URL', icon: 'link-outline', label: 'Paste a URL to Find', enabled: true, onPress: onPaste },
    { title: 'Gallery', icon: 'image-outline', label: 'Choose a screenshot or photo to Find', enabled: imagesAvailable, onPress: onGallery },
    { title: 'Camera', icon: 'camera-outline', label: 'Take a photo to Find', enabled: imagesAvailable, onPress: onCamera },
  ] as const;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: space.xs }}>
      {actions.map(action => {
        const disabled = !action.enabled || busy;
        return (
          <Pressable key={action.title} accessibilityRole="button" accessibilityLabel={action.label}
            accessibilityHint={!action.enabled ? 'Requires image capture support' : undefined}
            accessibilityState={{ disabled }} disabled={disabled} onPress={action.onPress}
            style={({ pressed }) => ({
              flex: 1, minWidth: 0, minHeight: 84,
              alignItems: 'center', justifyContent: 'center', gap: space.xxs,
              paddingHorizontal: space.xxs, paddingVertical: space.sm,
              borderRadius: 18, borderWidth: tokens.stroke.thin, borderColor: pressed ? colors.pressedBorder : colors.border,
              backgroundColor: pressed ? colors.pressed : colors.surface,
              shadowColor: colors.shadow, shadowOffset: { width: 0, height: 3 },
              shadowOpacity: pressed || disabled ? 0 : 0.12, shadowRadius: 6,
              elevation: pressed || disabled ? 0 : 2,
              opacity: controlOpacity(resolveControlPhase({ disabled, pressed }), tokens.motion.pressOpacity),
            })}>
            <Ionicons accessible={false} name={action.icon} size={26} color={action.enabled ? colors.icon : color.textMuted} />
            <Text style={[typeStyle(tokens, 'tileTitle'), { alignSelf: 'stretch', textAlign: 'center' }]}>
              {action.title}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
