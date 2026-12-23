import { PressFeedback } from '@/components/ui/PressFeedback';
import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { useThemeMode } from '@/contexts/ThemeContext';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { FEED_MIN_HIT_TARGET, hitSlopToMinTarget } from '@/src/ui/feedA11y';

import { ReelReaction, reelStyles } from './ReelReaction';

type Props = {
  reelCount?: number;
  isLiked: boolean;
  pending?: boolean;
  disabled?: boolean;
  immersive?: boolean;
  onPress: () => void;
};

/** Emit-only Reel Like control; parent owns auth, API, and optimistic state. */
export function LikeControl({
  isLiked,
  pending = false,
  disabled = false,
  reelCount,
  immersive = false,
  onPress,
}: Props) {
  const { tokens } = useThemeMode();
  const [pressed, setPressed] = React.useState(false);
  const phase = resolveControlPhase({
    disabled,
    pending,
    success: isLiked,
    pressed,
  });
  const color = immersive ? tokens.immersive.icon : tokens.color.icon;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={isLiked ? 'Unlike Reel' : 'Like Reel'}
      accessibilityState={{ disabled, busy: pending, selected: isLiked }}
      accessibilityValue={reelCount == null ? undefined : { text: String(reelCount) }}
      hitSlop={reelCount == null ? hitSlopToMinTarget(40) : undefined}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        reelCount != null ? reelStyles.target : styles.button,
        {
          backgroundColor: immersive ? 'transparent' : tokens.color.overlay,
          borderRadius: tokens.radius.pill,
          opacity: controlOpacity(phase, tokens.motion.pressOpacity),
        },
      ]}
    >
      {reelCount != null ? (
        <ReelReaction pressed={pressed} icon={isLiked ? 'heart' : 'heart-outline'} count={reelCount} />
      ) : (
        <PressFeedback pressed={pressed}>
          <Ionicons name={isLiked ? 'heart' : 'heart-outline'} size={ICON.toolbar} color={color} />
        </PressFeedback>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: FEED_MIN_HIT_TARGET,
    height: FEED_MIN_HIT_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
