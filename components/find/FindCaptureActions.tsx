import { BUTTON, ICON } from '@/src/theme/controls';
import React from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { HeaderGlow } from '@/components/chrome/HeaderGlow';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { FIND_HEADER, surfaceShadow } from '@/src/theme/tokens';

type Props = {
  compact?: boolean;
  onPaste: () => void;
  onGallery: () => void;
  onCamera: () => void;
  imagesAvailable: boolean;
  busy: boolean;
};

export function FindCaptureActions({ onPaste, onGallery, onCamera, imagesAvailable, busy, compact = false }: Props) {
  const { tokens } = useThemeMode();
  const { space } = tokens;
  const radius = tokens.radius.button;
  const actions = [
    { title: 'Paste link', icon: 'link-outline', label: 'Paste a URL to Find', enabled: true, onPress: onPaste },
    { title: 'Gallery', icon: 'image-outline', label: 'Choose a screenshot or photo to Find', enabled: imagesAvailable, onPress: onGallery },
    { title: 'Camera', icon: 'camera-outline', label: 'Take a photo to Find', enabled: imagesAvailable, onPress: onCamera },
  ] as const;

  return (
    <View style={{borderRadius: radius, ...surfaceShadow(tokens, 'floating')}}>
      <LinearGradient colors={FIND_HEADER.gradient} start={{x:0,y:0}} end={{x:1,y:0}}
        style={{flexDirection: 'row', alignItems: 'stretch', borderRadius: radius, overflow: 'hidden'}}>
        <HeaderGlow wide />
        {actions.map((action, index) => {
          const disabled = !action.enabled || busy;
          return (
            <React.Fragment key={action.title}>
              {index > 0 && <View pointerEvents="none" style={{
                alignSelf: 'center', height: space.xl, width: tokens.stroke.thin, backgroundColor: FIND_HEADER.outline,
              }} />}
              <Pressable accessibilityRole="button" accessibilityLabel={action.label}
                accessibilityHint={!action.enabled ? 'Requires image capture support' : undefined}
                accessibilityState={{disabled}} disabled={disabled} onPress={action.onPress}
                style={({pressed}) => ({
                  flex: 1, minWidth: 0, minHeight: compact ? BUTTON.dockCompact : BUTTON.dock, alignItems: 'center', justifyContent: 'center',
                  paddingHorizontal: space.xxs, paddingVertical: space.xs, gap: space.xxs,
                  opacity: disabled ? 0.55 : 1,
                  backgroundColor: pressed ? FIND_HEADER.glass : 'transparent',
                })}>
                <Ionicons accessible={false} name={action.icon} size={compact ? ICON.toolbar : ICON.navigation}
                  style={action.icon === 'link-outline' ? {transform: [{rotate: '-45deg'}]} : undefined}
                  color={FIND_HEADER.text} />
                <Text style={[typeStyle(tokens, 'tileTitle'),
                  {color: FIND_HEADER.text, textAlign: 'center'}]}>
                  {action.title}
                </Text>
              </Pressable>
            </React.Fragment>
          );
        })}
      </LinearGradient>
    </View>
  );
}
