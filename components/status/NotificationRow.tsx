import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { NOTIFICATIONS_HREF, notificationDestination } from '@/src/notifications/linking';
import type { NotificationItem } from '@/src/services/notificationsApi';
import { ICON } from '@/src/theme/controls';
import { PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { formatNotificationTime, notificationAvatarUrl, notificationIcon, notificationTone } from '@/src/ui/notificationsInbox';
import { INBOX_AVATAR_SIZE, NotificationRowFrame } from './NotificationRowFrame';

function EventMark({ item }: { item: NotificationItem }) {
  const tokens = useThemeTokens();
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  const [failed, setFailed] = useState<string | null>(null);
  const avatar = notificationAvatarUrl(item);
  const tone = notificationTone(item.type);
  const ink = tone === 'attention' ? tokens.color.warning : tone === 'success' ? tokens.color.successText
    : item.read ? tokens.color.textMuted : accent.ink;
  const surface = item.read || tone !== 'standard' ? tokens.color.surfaceSubtle : accent.tint;
  const social = item.category === 'social';
  const radius = social ? tokens.radius.pill : tokens.radius.compact;
  const icon = notificationIcon(item.type);
  return (
    <View style={{
      width: INBOX_AVATAR_SIZE, height: INBOX_AVATAR_SIZE, alignItems: 'center', justifyContent: 'center',
      borderRadius: radius, backgroundColor: surface,
    }}>
      {avatar && failed !== avatar ? (
        <>
          <Image recyclingKey={avatar} source={{ uri: avatar }} contentFit="cover" accessible={false}
            onError={() => setFailed(avatar)} style={{ width: '100%', height: '100%', borderRadius: radius }} />
          <View style={{ position: 'absolute', bottom: -tokens.space.xxs, right: -tokens.space.xxs,
            backgroundColor: accent.tint, borderRadius: radius, padding: tokens.space.xxs }}>
            <Ionicons name={icon} size={ICON.metadata} color={accent.ink} />
          </View>
        </>
      ) : <Ionicons name={icon} size={ICON.card} color={ink} />}
    </View>
  );
}

export function NotificationRow({ item, onPress, stackTime }: {
  item: NotificationItem;
  onPress: () => void;
  stackTime: boolean;
}) {
  const tokens = useThemeTokens();
  const { space, color } = tokens;
  const time = formatNotificationTime(item.updatedAt);
  const opensDetail = notificationDestination(item.deepLink) !== NOTIFICATIONS_HREF;
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={[`${item.read ? '' : 'Unread. '}${item.title}`, item.body, time].filter(Boolean).join('. ')}
      style={({ pressed }) => ({ opacity: pressed ? tokens.motion.pressOpacity : 1 })}>
      <NotificationRowFrame
        leading={<EventMark item={item} />}
        stackTime={stackTime}
        title={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            {!item.read && <View style={{ width: space.xs, height: space.xs,
              borderRadius: tokens.radius.pill, backgroundColor: color.primary }} />}
            <Text style={[typeStyle(tokens, 'cardTitleLarge'), { flexShrink: 1 },
              !item.read && { fontFamily: tokens.fontFamily.semibold }]}>{item.title}</Text>
          </View>
        }
        time={
          <View style={{ flexDirection: 'row', gap: space.xxs, alignItems: 'center' }}>
            {!!time && <Text style={typeStyle(tokens, 'tileMeta')}>{time}</Text>}
            {opensDetail && <Ionicons name="chevron-forward" size={ICON.metadata} color={color.textMuted} />}
          </View>
        }
      >
        {!!item.body && <Text style={typeStyle(tokens, 'caption')}>{item.body}</Text>}
      </NotificationRowFrame>
    </Pressable>
  );
}
