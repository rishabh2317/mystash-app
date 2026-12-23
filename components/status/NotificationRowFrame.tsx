import React from 'react';
import { View } from 'react-native';
import { raisedCardChrome } from '@/src/theme/tokens';
import { useThemeTokens } from '@/src/theme/useThemeTokens';

export const INBOX_AVATAR_SIZE = 40;

/** Keep loading and populated rows on the same grid. */
export function NotificationRowFrame({ leading, title, time, stackTime, children }: {
  leading: React.ReactNode;
  title: React.ReactNode;
  time: React.ReactNode;
  stackTime: boolean;
  children: React.ReactNode;
}) {
  const tokens = useThemeTokens();
  const { space } = tokens;
  return (
    <View style={[raisedCardChrome(tokens), {
      flexDirection: 'row', alignItems: 'flex-start', gap: space.sm,
      padding: space.cardPadding, marginBottom: space.listGap,
    }]}>
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: space.metadataGap }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <View style={{ flex: 1, minWidth: 0 }}>{title}</View>
          {!stackTime && time}
        </View>
        {children}
        {stackTime && time}
      </View>
    </View>
  );
}
