import { METRICS } from '@/src/theme/tokens';
import React from 'react';
import { DiscoverCreatorsToggle } from '@/components/profile/DiscoverCreatorsToggle';
import { StyleSheet, View } from 'react-native';

import { FollowControl } from '@/components/engagement/FollowControl';
import { ProfileContentTabs } from '@/components/profile/ProfileContentTabs';
import { ProfileIdentityHeader } from '@/components/profile/ProfileIdentityHeader';
import { ProfileStatsStrip } from '@/components/profile/ProfileStatsStrip';
import { ProfileShareButton } from '@/components/profile/ProfileShareButton';
import { useThemeMode } from '@/contexts/ThemeContext';
import type { CreatorViewModel } from '@/src/types/creator';
import { publicCreatorMetaLine, publicCreatorStats } from '@/src/ui/publicCreatorProfile';

export type CreatorProfileTab = 'collections' | 'videos' | 'products';

type Props = {
  creator: CreatorViewModel;
  isLight: boolean;
  isSelf: boolean;
  followPending?: boolean;
  activeTab: CreatorProfileTab;
  onFollowPress: () => void;
  onSharePress: () => void;
  onTabChange: (tab: CreatorProfileTab) => void;
  discoverExpanded: boolean;
  onToggleDiscover: () => void;
  /** Inserted between identity/actions and Collection/Products tabs. */
  afterIdentity?: React.ReactNode;
};

/**
 * LTK-style Follow (filled primary) + Share (outlined) pair for the public storefront.
 */
function ProfileActionRow({
  isSelf,
  isLight,
  isFollowing,
  followPending,
  onFollowPress,
  onSharePress,
  discoverExpanded,
  onToggleDiscover,
}: {
  isSelf: boolean;
  isLight: boolean;
  isFollowing: boolean | undefined;
  followPending?: boolean;
  onFollowPress: () => void;
  onSharePress: () => void;
  discoverExpanded: boolean;
  onToggleDiscover: () => void;
}) {
  const { tokens } = useThemeMode();

  return (
    <View style={[styles.actions, { gap: tokens.space.sm }]}>
      <View style={styles.actionFlex}>
        {isSelf ? (
          <FollowControl
            isFollowing
            isLight={isLight}
            disabled
            fullWidth
            slim
            radius="md"
            labelOverride="You"
            onPress={() => {}}
          />
        ) : (
          <FollowControl
            isFollowing={isFollowing}
            pending={followPending}
            isLight={isLight}
            emphasis="brand"
            fullWidth
            slim
            radius="md"
            onPress={onFollowPress}
          />
        )}
      </View>
      <ProfileShareButton onPress={onSharePress} />
      <DiscoverCreatorsToggle expanded={discoverExpanded} onPress={onToggleDiscover} />
    </View>
  );
}

export function CreatorProfileHeader({
  creator,
  isLight,
  isSelf,
  followPending,
  activeTab,
  onFollowPress,
  onSharePress,
  discoverExpanded,
  onToggleDiscover,
  onTabChange,
  afterIdentity,
}: Props) {
  const { tokens } = useThemeMode();
  const metaInput = {
    collectionCount: creator.collectionCount,
    followersCount: creator.followersCount,
    followingCount: creator.followingCount,
  };

  return (
    <View style={[styles.wrap, { gap: tokens.space.md, paddingBottom: tokens.space.xs }]}>
      <ProfileIdentityHeader
        creator={creator}
        showHandle={false}
        statsSlot={
          <ProfileStatsStrip
            compact
            stats={publicCreatorStats(metaInput)}
            accessibilityLabel={publicCreatorMetaLine(metaInput)}
          />
        }
        action={
          <ProfileActionRow
            isSelf={isSelf}
            isLight={isLight}
            isFollowing={creator.isFollowing}
            followPending={followPending}
            onFollowPress={onFollowPress}
            onSharePress={onSharePress}
            discoverExpanded={discoverExpanded}
            onToggleDiscover={onToggleDiscover}
          />
        }
      />

      {afterIdentity}

      <ProfileContentTabs
        tabs={
          [
            { id: 'collections', label: 'Collections' },
            { id: 'videos', label: 'Videos' },
            { id: 'products', label: 'Products' },
          ] as const
        }
        active={activeTab}
        onChange={onTabChange}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingTop: METRICS.space.xxs },
  actions: {
    flexDirection: 'row',
    alignItems: 'stretch',
    width: '100%',
  },
  actionFlex: {
    flex: 1,
  },
});
