import { METRICS } from '@/src/theme/tokens';
import { ICON } from '@/src/theme/controls';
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
        gap: METRICS.space.xxs,
        paddingHorizontal: 9,
        paddingVertical: METRICS.space.xxs,
        borderRadius: tokens.radius.pill,
        backgroundColor: tokens.color.surfaceRaised,
      }}
    >
      <Ionicons accessible={false} name="lock-closed-outline" size={ICON.metadata} color={tokens.color.text} />
      <Text style={typeStyle(tokens, 'caption')}>{compact ? 'Preview' : 'Private preview'}</Text>
    </View>
  );
}
