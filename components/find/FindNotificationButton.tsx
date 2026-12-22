import { FIND_HEADER } from '@/src/theme/tokens';
import React from 'react';
import { Pressable } from 'react-native';
import { NotificationBell } from '@/components/chrome/NotificationBell';
import { useRouter } from 'expo-router';
import { useNotificationsContext } from '@/contexts/NotificationsContext';
import { NOTIFICATIONS_HREF } from '@/src/notifications/linking';
import { NOTIFICATIONS_COPY } from '@/src/ui/notificationsInbox';
export function FindNotificationButton() {
  const router = useRouter(), notifications = useNotificationsContext();
  return <Pressable accessibilityRole="button" accessibilityLabel={NOTIFICATIONS_COPY.bellLabel(notifications.unread)}
    onPress={() => router.push(notifications.enabled ? NOTIFICATIONS_HREF : '/settings')}
    style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
    <NotificationBell color={FIND_HEADER.text} dotColor={FIND_HEADER.unread} unread={notifications.unread.unread} />
  </Pressable>;
}
