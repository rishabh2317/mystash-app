import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';

import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';

type Props = {
  title?: string;
  disclosure?: {
    icon: React.ComponentProps<typeof Ionicons>['name'];
    expanded: boolean;
    onPress: () => void;
  };
  children: React.ReactNode;
};

/** One surface per settings group — rows share hairline dividers. */
export function SettingsSection({ title, disclosure, children }: Props) {
  const { tokens } = useThemeMode();
  const items = React.Children.toArray(children).filter(Boolean);

  return (
    <View style={{ gap: tokens.space.xs }}>
      {title && !disclosure ? (
        <Text accessibilityRole="header"
          style={[typeStyle(tokens, 'caption'), {
            fontFamily: tokens.fontFamily.semibold,
            color: tokens.color.textMuted,
            paddingHorizontal: tokens.space.xxs,
          }]}
        >
          {title}
        </Text>
      ) : null}

      <View
        style={[
          styles.group,
          {
            backgroundColor: tokens.color.surface,
            borderColor: tokens.color.divider,
            borderRadius: tokens.radius.xl,
          },
        ]}
      >
        {disclosure && (
          <Pressable accessibilityRole="button" accessibilityLabel={title}
            accessibilityState={{ expanded: disclosure.expanded }} onPress={disclosure.onPress}
            style={({ pressed }) => ({
              flexDirection: 'row', alignItems: 'center', minHeight: 60, gap: tokens.space.sm,
              paddingHorizontal: tokens.space.md, paddingVertical: tokens.space.sm,
              backgroundColor: pressed ? tokens.color.surfaceSubtle : tokens.color.surface,
            })}>
            <Ionicons accessible={false} name={disclosure.icon} size={20} color={tokens.color.text} />
            <Text style={[typeStyle(tokens, 'body'), { flex: 1, fontFamily: tokens.fontFamily.semibold }]}>{title}</Text>
            <Ionicons accessible={false} name={disclosure.expanded ? 'chevron-up' : 'chevron-down'} size={16} color={tokens.color.textMuted} />
          </Pressable>
        )}
        {(!disclosure || disclosure.expanded) && items.map((child, index) => (
          <View
            key={index}
            style={{
              borderTopWidth: index === 0 && !disclosure ? 0 : StyleSheet.hairlineWidth,
              borderTopColor: tokens.color.divider,
            }}
          >
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
});
