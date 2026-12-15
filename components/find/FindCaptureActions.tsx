import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { TactileFilterChip } from '@/components/ui/TactileFilterChip';
import { FIND_ACTION_INK, FIND_ACTION_TINT } from '@/src/theme/tokens';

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
  const { color, space } = tokens;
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
          <TactileFilterChip shape="tile" faceTint={FIND_ACTION_TINT[tokens.mode]} key={action.title} accessibilityRole="button" accessibilityLabel={action.label}
            disabled={disabled} onPress={action.onPress}
            accessibilityHint={!action.enabled ? 'Requires image capture support' : undefined}
            containerStyle={{flex:1,minWidth:0}} contentStyle={{minHeight:compact ? 64 : 84,alignItems:'center',justifyContent:'center',
              gap:space.xxs,paddingHorizontal:space.xxs,paddingVertical:compact ? space.xxs : space.sm}}>
            <Ionicons accessible={false} name={action.icon} size={compact ? 20 : 26} color={action.enabled ? FIND_ACTION_INK[tokens.mode] : color.textMuted} />
            <Text style={[typeStyle(tokens, 'tileTitle'), { alignSelf: 'stretch', textAlign: 'center' }]}>
              {action.title}
            </Text>
          </TactileFilterChip>
        );
      })}
    </View>
  );
}
