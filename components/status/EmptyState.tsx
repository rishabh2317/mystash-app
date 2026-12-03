import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';

import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';

type Props = {
  fill?: boolean;
  title: string;
  body?: string;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  artwork?: React.ReactNode;
  action?: string;
  onAction?: () => void;
  secondaryAction?: string;
  onSecondaryAction?: () => void;
  onLayout?: React.ComponentProps<typeof View>['onLayout'];
};

export function EmptyState({ fill, title, body, icon = 'albums-outline', artwork, action, onAction,
  secondaryAction, onSecondaryAction, onLayout }: Props) {
  const tokens = useThemeTokens();
  return <View onLayout={onLayout} style={{ ...(fill ? { flex: 1, justifyContent: 'center' as const } : {}), alignSelf: 'center', width: '100%', maxWidth: 480,
    alignItems: 'center', gap: tokens.space.sm, paddingHorizontal: tokens.space.md, paddingVertical: tokens.space.lg }}>
    {artwork ?? <Ionicons accessible={false} importantForAccessibility="no-hide-descendants" name={icon} size={28} color={tokens.color.textMuted} />}
    <Text accessibilityRole="header" style={[typeStyle(tokens, 'sectionTitle'), { textAlign: 'center' }]}>{title}</Text>
    {body ? <Text style={[typeStyle(tokens, 'bodyMuted'), { textAlign: 'center' }]}>{body}</Text> : null}
    {action && onAction ? <ActionButton label={action} onPress={onAction} variant="filled" wrapLabel minTouchHeight={48} /> : null}
    {secondaryAction && onSecondaryAction ? <ActionButton label={secondaryAction} onPress={onSecondaryAction} variant="quiet" wrapLabel minTouchHeight={48} /> : null}
  </View>;
}
