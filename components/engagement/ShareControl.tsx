import { ICON } from '@/src/theme/controls';
import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useThemeMode } from '@/contexts/ThemeContext';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';

import { ReelReaction, reelStyles } from './ReelReaction';

type Props = {
  reelCount?: number;
  /** @deprecated Colors come from ThemeMode tokens. */
  isLight?: boolean;
  /** White-on-dark styling for feed reel action rail. */
  immersive?: boolean;
  disabled?: boolean;
  pending?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
};

/** Emit-only Share control — parents own native Share.share orchestration. */
export function ShareControl({
  disabled = false,
  pending = false,
  reelCount,
  immersive = false,
  accessibilityLabel = 'Share',
  onPress,
}: Props) {
  const { tokens } = useThemeMode();
  const [pressed, setPressed] = React.useState(false);
  const phase = resolveControlPhase({ disabled, pending, pressed });

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || pending}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: disabled || pending, busy: pending }}
      accessibilityValue={reelCount == null ? undefined : { text: String(reelCount) }}
      hitSlop={reelCount == null ? hitSlopToMinTarget(40) : undefined}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        reelCount != null ? reelStyles.target : styles.btn,
        {
          backgroundColor: 'transparent',
          borderRadius: tokens.radius.pill,
          opacity: controlOpacity(phase, tokens.motion.pressOpacity),
        },
      ]}
    >
      {reelCount != null ? (
        <ReelReaction icon="paper-plane-outline" count={reelCount} />
      ) : (
        <Ionicons
          name="paper-plane-outline"
          size={ICON.card}
          color={immersive ? tokens.immersive.icon : tokens.color.icon}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
