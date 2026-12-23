import { METRICS } from '@/src/theme/tokens';
import { PressFeedback } from '@/components/ui/PressFeedback';
import { ICON } from '@/src/theme/controls';
import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/ui/Text';
import { Ionicons } from '@expo/vector-icons';

import { useThemeMode } from '@/contexts/ThemeContext';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';

import { ReelReaction, reelStyles } from './ReelReaction';

type Props = {
  reelCount?: number;
  isSaved: boolean;
  pending?: boolean;
  disabled?: boolean;
  /** Icon-only control (matches ShareControl sizing). */
  iconOnly?: boolean;
  /** White-on-dark styling for feed reel action rail. */
  immersive?: boolean;
  /** @deprecated Colors come from ThemeMode tokens. Kept so call sites stay stable. */
  isLight?: boolean;
  onPress: () => void;
};

/** Emit-only Save control — parents own auth + Engagement API. */
export function SaveControl({
  isSaved,
  pending = false,
  disabled = false,
  iconOnly = false,
  reelCount,
  immersive = false,
  onPress,
}: Props) {
  const { tokens } = useThemeMode();
  const [pressed, setPressed] = React.useState(false);
  const phase = resolveControlPhase({
    disabled,
    pending,
    success: isSaved,
    pressed,
  });
  const color = immersive ? tokens.immersive.text : tokens.color.text;
  const iconColor = immersive
    ? tokens.immersive.icon
    : iconOnly
      ? tokens.color.icon
      : color;
  const label = isSaved ? 'Saved' : 'Save';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: pending, selected: isSaved }}
      accessibilityValue={reelCount == null ? undefined : { text: String(reelCount) }}
      hitSlop={reelCount == null ? hitSlopToMinTarget(40) : undefined}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        reelCount != null ? reelStyles.target : iconOnly ? styles.iconBtn : styles.btn,
        {
          backgroundColor: immersive
            ? 'transparent'
            : iconOnly
              ? 'transparent'
              : tokens.color.overlay,
          borderRadius: iconOnly ? tokens.radius.pill : tokens.radius.md,
          opacity: controlOpacity(phase, tokens.motion.pressOpacity),
        },
      ]}
    >
      {reelCount != null ? (
        <ReelReaction pressed={pressed} icon={isSaved ? 'bookmark' : 'bookmark-outline'} count={reelCount} />
      ) : (
        <>
          <PressFeedback pressed={pressed}>
            <Ionicons
              name={isSaved ? 'bookmark' : 'bookmark-outline'}
              size={iconOnly ? ICON.card : ICON.inline}
              color={iconOnly ? iconColor : color}
            />
          </PressFeedback>
          {iconOnly ? null : (
              <Text style={[styles.label, { color, fontSize: tokens.fontSize.bodyStrong }]}>{label}</Text>
            )}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 40,
    paddingHorizontal: METRICS.space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: METRICS.space.compactInset,
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontWeight: METRICS.fontWeight.bold,
  },
});
