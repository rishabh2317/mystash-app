import { Image } from 'expo-image';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { FollowControl } from '@/components/engagement/FollowControl';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useCreatorFollowHandler } from '@/src/services/creatorFollowOrchestration';
import type { FollowedCreator } from '@/src/ui/followingCreators';
import { METRICS, outlineCardChrome, raisedCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import type { DiscoverCreatorSuggestion } from '@/src/ui/discoverCreators';
import { formatEngagementCount } from '@/src/ui/formatEngagementCount';

type Props = (
  | { variant: 'compact' | 'detail'; suggestion: DiscoverCreatorSuggestion }
  | { variant: 'following'; suggestion: { creator: FollowedCreator } }
) & {
  exploreWidth?: number;
  isSelf?: boolean;
  onPressCreator: (username: string) => void;
};

/**
 * Shared creator identity, follow behavior and avatar across Discover and Following.
 * Follow uses existing `useCreatorFollowHandler`; media/social proof only when real.
 */
export function DiscoverCreatorSuggestionCard({
  suggestion,
  variant,
  exploreWidth,
  isSelf: ownCard = false,
  onPressCreator,
}: Props) {
  const { tokens } = useThemeMode();
  const { creator } = suggestion;
  const handle = creator.username.replace(/^@/, '');
  const name = creator.displayName?.trim() || `@${handle}`;
  const showHandle = name !== `@${handle}`;
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const { isFollowing, followPending, onFollowPress, followerDelta, self: isSelf } = useCreatorFollowHandler({
    creatorId: creator.userId, username: handle, isSelf: ownCard,
  });

  const avatarStyle = exploreWidth ? {width:48, height:48, borderRadius:tokens.radius.pill} : styles.avatar;
  const avatar = creator.avatarUrl && failedAvatar !== creator.avatarUrl ? (
    <Image source={{ uri: creator.avatarUrl }} style={avatarStyle} contentFit="cover" onError={() => setFailedAvatar(creator.avatarUrl)} />
  ) : (
    <View
      style={[
        avatarStyle,
        styles.avatarFallback,
        { backgroundColor: tokens.color.surfaceSubtle, borderColor: tokens.color.border },
      ]}
    >
      <Text style={[typeStyle(tokens, 'tileTitle'), { color: tokens.color.textMuted }]}>
        {(Array.from(name.replace(/^@/, ''))[0] ?? '?').toUpperCase()}
      </Text>
    </View>
  );

  if (variant === 'following') {
    return (
      <View style={[styles.detailHeader, raisedCardChrome(tokens), { padding: tokens.space.sm, gap: tokens.space.sm }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={showHandle ? `${name}, @${handle}` : name}
          onPress={() => onPressCreator(handle)}
          style={({pressed}) => [styles.detailHeader, {flex: 1, minWidth: 0, gap: tokens.space.sm,
            opacity: pressed ? tokens.motion.pressOpacity : 1}]}>
          {avatar}
          <View style={styles.detailIdentity}>
            <Text numberOfLines={1} style={typeStyle(tokens, 'cardTitle')}>{name}</Text>
            {showHandle && <Text numberOfLines={1} style={typeStyle(tokens, 'tileMeta')}>@{handle}</Text>}
          </View>
        </Pressable>
        <FollowControl isFollowing={isFollowing} pending={followPending} slim radius="md" emphasis="discovery"
          onPress={() => void onFollowPress()} />
      </View>
    );
  }

  const {previewUrls, followedByLabel} = suggestion;
  const count = Math.max(0, suggestion.creator.followersCount + followerDelta - (suggestion.followerBaseline ?? 0));
  const followers = formatEngagementCount(count) + (count === 1 ? ' follower' : ' followers');
  if (variant === 'compact') {
    return (
      <Pressable
        onPress={() => onPressCreator(handle)}
        accessibilityRole="button"
        accessibilityLabel={`${name}, @${handle}`}
        style={({ pressed }) => [
          styles.compactCard,
          exploreWidth ? {
            ...raisedCardChrome(tokens),
            width: exploreWidth, borderWidth: 0, paddingHorizontal: tokens.space.xs,
            paddingVertical: tokens.space.xs, gap: tokens.space.xxs,
          } : { ...outlineCardChrome(tokens), borderRadius: tokens.radius.md },
          { opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity) },
        ]}
      >
        {avatar}
        <Text style={typeStyle(tokens, 'cardTitle')} numberOfLines={1}>
          {handle}
        </Text>
        {followedByLabel ? (
          <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={2}>
            {followedByLabel}
          </Text>
        ) : (
          <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1}>
            {followers}
          </Text>
        )}
        {!isSelf ? (
          <View style={styles.compactFollow}>
            <FollowControl
              isFollowing={isFollowing}
              pending={followPending}
              emphasis="discovery"
              slim
              fullWidth
              radius="md"
              onPress={() => void onFollowPress()}
            />
          </View>
        ) : null}
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={() => onPressCreator(handle)}
      accessibilityRole="button"
      accessibilityLabel={`${name}, @${handle}`}
      style={({ pressed }) => [
        styles.detailCard,
        {
          ...outlineCardChrome(tokens),
          borderRadius: tokens.radius.md,
          opacity: controlOpacity(resolveControlPhase({ pressed }), tokens.motion.pressOpacity),
        },
      ]}
    >
      <View style={[styles.detailHeader, { gap: tokens.space.sm }]}>
        {avatar}
        <View style={styles.detailIdentity}>
          <Text style={typeStyle(tokens, 'cardTitle')} numberOfLines={1}>
            {handle}
          </Text>
          <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1}>
            {followers}
          </Text>
        </View>
        {!isSelf ? (
          <FollowControl
            isFollowing={isFollowing}
            pending={followPending}
            emphasis="discovery"
            slim
            radius="md"
            onPress={() => void onFollowPress()}
          />
        ) : null}
      </View>

      {previewUrls.length > 0 ? (
        <View style={[styles.mediaRow, { gap: tokens.space.xxs }]}>
          {previewUrls.slice(0, 3).map((uri) => (
            <View
              key={uri}
              style={[
                styles.mediaCell,
                {
                  borderRadius: tokens.radius.sm,
                  backgroundColor: tokens.color.surfaceSubtle,
                },
              ]}
            >
              <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
            </View>
          ))}
          {previewUrls.length < 3
            ? Array.from({ length: 3 - previewUrls.length }).map((_, i) => (
                <View
                  key={`empty-${i}`}
                  style={[
                    styles.mediaCell,
                    {
                      borderRadius: tokens.radius.sm,
                      backgroundColor: tokens.color.surfaceSubtle,
                    },
                  ]}
                />
              ))
            : null}
        </View>
      ) : null}

      {followedByLabel ? (
        <Text style={typeStyle(tokens, 'tileMeta')} numberOfLines={1}>
          {followedByLabel}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  compactCard: {
    width: 132,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: METRICS.space.controlInset,
    paddingTop: METRICS.space.sm,
    paddingBottom: METRICS.space.controlInset,
    alignItems: 'center',
    gap: METRICS.space.compactInset,
  },
  compactFollow: {
    width: '100%',
    marginTop: METRICS.space.hair,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  detailCard: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: METRICS.space.sm,
    gap: METRICS.space.controlInset,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailIdentity: {
    flex: 1,
    minWidth: 0,
    gap: METRICS.space.hair,
  },
  mediaRow: {
    flexDirection: 'row',
  },
  mediaCell: {
    flex: 1,
    aspectRatio: 1,
    overflow: 'hidden',
  },
});
