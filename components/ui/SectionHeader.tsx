import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { type TypeRole, typeStyle } from '@/src/theme/typography';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';

type Props = {
  title: string;
  /** Quieter supporting line under the title. */
  subtitle?: string | null;
  /** Trailing text action (e.g. "View all"). */
  actionLabel?: string;
  onActionPress?: () => void;
  actionAccessibilityLabel?: string;
  /** Default `sectionTitle`. Profile rails use `tileTitle` to match tab/card headings. */
  titleRole?: Extract<TypeRole, 'sectionTitle' | 'tileTitle' | 'featuredTitle' | 'chromeTitle'>;
};

/**
 * Canonical section heading: strong title, quiet subtitle, one optional
 * trailing action. Sections never style their own heading.
 */
export function SectionHeader({
  title,
  subtitle,
  actionLabel,
  onActionPress,
  actionAccessibilityLabel,
  titleRole = 'sectionTitle',
}: Props) {
  const { tokens } = useThemeMode();
  const showAction = Boolean(actionLabel && onActionPress);

  return (
    <View style={[styles.row, { gap: tokens.space.sm }]}>
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={typeStyle(tokens, titleRole)}>{title}</Text>
        {subtitle ? (
          <Text
            style={[
              typeStyle(tokens, 'bodyMuted'),
              {
                fontSize: tokens.fontSize.label,
                lineHeight: tokens.lineHeight.label,
                marginTop: tokens.space.metadataGap,
              },
            ]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {showAction ? (
        <Pressable
          onPress={onActionPress}
          accessibilityRole="button"
          accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
          style={({ pressed }) => ({
            minHeight: MIN_TOUCH_TARGET,
            minWidth: MIN_TOUCH_TARGET,
            justifyContent: 'center',
            alignItems: 'flex-end',
            ...(titleRole === 'chromeTitle' && {
              minWidth: tokens.space.xxl + tokens.space.xs,
              alignItems: 'flex-end' as const,
            }),
            opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
          })}
        >
          <Text numberOfLines={titleRole === 'chromeTitle' ? 1 : undefined} style={typeStyle(tokens, 'link')}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
});
