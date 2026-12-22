import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';

export function OwnerPreviewBadge({ compact = false }: { compact?: boolean }) {
  const tokens = useThemeTokens();
  return (
    <View
      accessible
      accessibilityLabel="Private preview. Only you can see this view."
      style={{
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: tokens.radius.pill,
        backgroundColor: tokens.color.surfaceRaised,
      }}
    >
      <Ionicons accessible={false} name="lock-closed-outline" size={13} color={tokens.color.text} />
      <Text style={typeStyle(tokens, 'caption')}>{compact ? 'Preview' : 'Private preview'}</Text>
    </View>
  );
}
