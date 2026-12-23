import { CHROME } from '@/src/theme/palettes';
import { METRICS, surfaceShadow } from '@/src/theme/tokens';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useThemeMode } from '@/contexts/ThemeContext';
import type { ToastTone } from '@/src/ui/contracts';
import { apiFailureMessage } from '@/src/ui/apiFailure';

type Props = {
  tone: ToastTone;
  title: string;
  onDismiss?: () => void;
};

/**
 * Minimal toast rendered into FeedbackHost (UX-CREATE-B.6 / UX-B toast contract).
 * Screens call useAppToast(); they must not invent a parallel toast host.
 */
export function AppToast({ tone, title, onDismiss }: Props) {
  const displayTitle = tone === 'error' ? apiFailureMessage(title) : title;
  const insets = useSafeAreaInsets();
  const { tokens } = useThemeMode();
  const bg =
    tone === 'success'
      ? tokens.color.successFill
      : tone === 'error'
        ? tokens.color.dangerFill
        : CHROME[tokens.mode].toast;
  const fg = tone === 'info' ? tokens.color.text : tone === 'error' ? tokens.color.dangerOn : tokens.color.successOn;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { paddingTop: Math.max(insets.top, 12) + 8 }]}
    >
      <Pressable
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        onPress={onDismiss}
        style={[
          styles.toast,
          surfaceShadow(tokens, 'floating'),
          {borderRadius: tokens.radius.card},
          {
            backgroundColor: bg,
            borderColor: tokens.color.border,
          },
        ]}
      >
        <Text style={[styles.title, { color: fg }]} numberOfLines={3}>
          {displayTitle}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: METRICS.space.md,
  },
  toast: {
    maxWidth: 420,
    width: '100%',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: METRICS.space.mediaGutter,
    paddingVertical: METRICS.space.sm,
  },
  title: {
    fontSize: METRICS.fontSize.supporting,
    fontWeight: METRICS.fontWeight.bold,
    lineHeight: METRICS.lineHeight.caption,
    textAlign: 'center',
  },
});
