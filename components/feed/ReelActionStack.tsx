import { ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { reelStyles } from '@/components/engagement/ReelReaction';

import { SaveControl } from '@/components/engagement/SaveControl';
import { ShareControl } from '@/components/engagement/ShareControl';
import { LikeControl } from '@/components/engagement/LikeControl';
import { useThemeMode } from '@/contexts/ThemeContext';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import type { FeedReelLike, FeedReelSave, FeedReelShare } from '@/src/ui/feedReelTypes';

type Props = {
  onVolumeToggle?: () => void;
  isMuted?: boolean;
  like?: FeedReelLike | null;
  save?: FeedReelSave | null;
  share?: FeedReelShare | null;
  /** Distance from stage bottom to the bottom of the action rail. */
  bottomOffset: number;
};

export function ReelActionStack({
  onVolumeToggle,
  isMuted,
  like,
  save,
  share,
  bottomOffset,
}: Props) {
  const { tokens } = useThemeMode();
  if (!onVolumeToggle && !like && !save && !share) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        {
          right: tokens.space.md,
          bottom: Math.max(bottomOffset, tokens.space.xl),
          gap: tokens.space.sm,
        },
      ]}
    >
      {onVolumeToggle ? (
        <Pressable
          onPress={onVolumeToggle}
          accessibilityRole="button"
          accessibilityLabel={isMuted ? 'Unmute' : 'Mute'}
          accessibilityState={{ selected: isMuted }}
          style={({ pressed }) => [
            reelStyles.target,
            {
              marginBottom: tokens.space.xs,
              borderRadius: tokens.radius.pill,
              opacity: controlOpacity(
                resolveControlPhase({ pressed }),
                tokens.motion.pressOpacity,
              ),
            },
          ]}
        >
          <Ionicons
            name={isMuted ? 'volume-mute-outline' : 'volume-high-outline'}
            size={ICON.toolbar}
            style={reelStyles.shadow}
            color={tokens.immersive.icon}
          />
        </Pressable>
      ) : null}
      {like ? (
        <LikeControl
          isLiked={like.isLiked}
          pending={like.pending}
          reelCount={like.count}
          immersive
          onPress={like.onPress}
        />
      ) : null}
      {save ? (
        <SaveControl
          isSaved={save.isSaved}
          pending={save.pending}
          iconOnly
          reelCount={save.count}
          immersive
          onPress={save.onPress}
        />
      ) : null}
      {share ? (
        <ShareControl
          reelCount={share.count}
          immersive
          onPress={share.onPress}
          accessibilityLabel={share.accessibilityLabel}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    zIndex: 20,
    alignItems: 'center',
  },
});
