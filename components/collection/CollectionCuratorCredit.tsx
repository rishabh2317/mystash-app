import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { FollowControl } from '@/components/engagement/FollowControl';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_HEADER } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { CollectionDetailViewModel } from '@/src/types/collectionDetail';
import { COLLECTION_SECTION_COPY } from '@/src/ui/collectionSections';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';

type Props = {
  collection: CollectionDetailViewModel;
  onCreatorPress?: () => void;
  isFollowing?: boolean;
  followPending?: boolean;
  onFollowPress?: () => void;
};

/** Matches “Curated by” + handle line stack (tileMeta + bodyMuted + 1px gap). */
const COPY_STACK_GAP = 1;

/** One profile target with a separate follow control. */
export function CollectionCuratorCredit({
  collection,
  onCreatorPress,
  isFollowing,
  followPending = false,
  onFollowPress,
}: Props) {
  const { tokens } = useThemeMode();
  const username = collection.creator.username?.trim() || null;
  const handle = username ? `@${username}` : null;
  const a11yLabel = handle
    ? `${COLLECTION_SECTION_COPY.curatedBy} ${handle}`
    : COLLECTION_SECTION_COPY.curatedBy;
  const avatarUrl = collection.creator.avatarUrl?.trim() || null;
  const [avatarFailed, setAvatarFailed] = useState(false);
  const showAvatar = Boolean(avatarUrl) && !avatarFailed;
  const avatarSize = tokens.lineHeight.caption + tokens.lineHeight.body + COPY_STACK_GAP;

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  if (!handle) return null;

  return (
    <View
      style={[
        styles.row,
        {
          gap: tokens.space.xs,
          paddingTop: tokens.space.sm,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: tokens.immersive.borderStrong,
        },
      ]}
    >
      <Pressable
        onPress={onCreatorPress}
        disabled={!onCreatorPress}
        accessibilityRole={onCreatorPress ? 'link' : 'text'}
        accessibilityLabel={a11yLabel}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.space.sm,
          opacity: controlOpacity(
            resolveControlPhase({ pressed: pressed && Boolean(onCreatorPress) }),
            tokens.motion.pressOpacity,
          ),
        })}
      >
        {showAvatar ? (
          <Image
            source={{ uri: avatarUrl ?? undefined }}
            style={[
              styles.avatar,
              {
                width: avatarSize,
                height: avatarSize,
                borderRadius: tokens.radius.pill,
                borderWidth: tokens.stroke.hairline,
                borderColor: FIND_HEADER.outline,
              },
            ]}
            contentFit="cover"
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <View
            style={[
              styles.avatar,
              styles.avatarFallback,
              {
                width: avatarSize,
                height: avatarSize,
                borderRadius: tokens.radius.pill,
                backgroundColor: FIND_HEADER.glass,
                borderWidth: tokens.stroke.hairline,
                borderColor: FIND_HEADER.outline,
              },
            ]}
            accessibilityLabel="Default profile picture"
          >
            <Ionicons name="person-outline" size={Math.round(avatarSize * 0.45)} color={FIND_HEADER.muted} />
          </View>
        )}
        <View style={[styles.copy, { gap: COPY_STACK_GAP }]}>
          <Text style={[typeStyle(tokens, 'tileMeta'), { color: FIND_HEADER.muted }]}>
            {COLLECTION_SECTION_COPY.curatedBy}
          </Text>
          <Text style={[typeStyle(tokens, 'tileTitle'), { color: FIND_HEADER.text }]} numberOfLines={1}>
            {handle}
          </Text>
        </View>
      </Pressable>
      {onFollowPress ? (
        <FollowControl
          isFollowing={isFollowing}
          pending={followPending}
          emphasis="brand"
          immersive
          slim
          radius="md"
          onPress={onFollowPress}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    flexShrink: 0,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
});
