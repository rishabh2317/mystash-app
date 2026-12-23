import { ICON } from '@/src/theme/controls';
import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';

import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';

import { outlineCardChrome } from '@/src/theme/tokens';

type Props = {
  title?: string;
  disclosure?: {
    icon: React.ComponentProps<typeof Ionicons>['name'];
    expanded: boolean;
    onPress: () => void;
  };
  children: React.ReactNode;
};

const SettingsCardContext = React.createContext(false);

/** One surface per settings group — rows share hairline dividers. */
export function SettingsSection({ title, disclosure, children }: Props) {
  const { tokens } = useThemeMode();
  const chrome = outlineCardChrome(tokens);
  const items = React.Children.toArray(children).filter(Boolean);

  const insideCard = React.useContext(SettingsCardContext);
  const rows = items.map((child, index) => (
    <View key={index} style={{
      borderTopWidth: index === 0 && !disclosure ? 0 : StyleSheet.hairlineWidth,
      borderTopColor: tokens.color.divider,
    }}>
      {child}
    </View>
  ));

  if (insideCard && !disclosure) {
    return <View>
      {title && <Text accessibilityRole="header" style={[typeStyle(tokens, 'sectionTitle'), {
        color: tokens.color.textMuted, paddingHorizontal: tokens.space.md, paddingTop: tokens.space.md,
      }]}>{title}</Text>}
      {rows}
    </View>;
  }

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

      <View style={[chrome, { borderRadius: tokens.radius.xl }]}>
        <View style={[styles.group, { borderRadius: tokens.radius.xl, borderColor: chrome.borderColor }]}>
          {disclosure && (
            <Pressable accessibilityRole="button" accessibilityLabel={title}
              accessibilityState={{ expanded: disclosure.expanded }} onPress={disclosure.onPress}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', minHeight: 60, gap: tokens.space.sm,
                paddingHorizontal: tokens.space.roomyCardPadding, paddingVertical: tokens.space.cardPadding,
                backgroundColor: pressed ? tokens.color.surfaceSubtle : tokens.color.surface,
              })}>
              <Ionicons accessible={false} name={disclosure.icon} size={ICON.card} color={tokens.color.text} />
              <Text style={[typeStyle(tokens, 'sectionTitle'), { flex: 1 }]}>{title}</Text>
              <Ionicons accessible={false} name={disclosure.expanded ? 'chevron-up' : 'chevron-down'} size={ICON.chevron} color={tokens.color.textMuted} />
            </Pressable>
          )}
          {(!disclosure || disclosure.expanded) && (
            <SettingsCardContext.Provider value={true}>{rows}</SettingsCardContext.Provider>
          )}
        </View>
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
