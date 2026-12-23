import React from 'react';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { INBOX_AVATAR_SIZE, NotificationRowFrame } from './NotificationRowFrame';

export function NotificationRowSkeleton({ stackTime = false }: { stackTime?: boolean }) {
  const tokens = useThemeTokens();
  return (
    <NotificationRowFrame
      stackTime={stackTime}
      leading={<SkeletonBlock width={INBOX_AVATAR_SIZE} height={INBOX_AVATAR_SIZE} radius={tokens.radius.compact} />}
      title={<SkeletonBlock height={tokens.lineHeight.supporting} width="75%" />}
      time={<SkeletonBlock width={24} height={tokens.lineHeight.metadata} />}
    >
      <SkeletonBlock height={tokens.lineHeight.caption} />
      <SkeletonBlock height={tokens.lineHeight.caption - tokens.space.metadataGap} width="65%" />
    </NotificationRowFrame>
  );
}
