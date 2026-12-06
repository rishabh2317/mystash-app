import React from 'react';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { usePushPermission } from '@/src/hooks/usePushPermission';
import { PUSH_COPY, pushSettingsValue } from '@/src/ui/notificationsInbox';
import { SettingsRow } from './SettingsRow';

export function PushPermissionRow() {
  const push = usePushPermission();
  if (Platform.OS !== 'web' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return <SettingsRow icon="phone-portrait-outline" title={PUSH_COPY.settingsRow}
      subtitle="Open the installed Mystash app to manage device alerts." />;
  }
  if (!push.supported) return null;
  return <SettingsRow icon="phone-portrait-outline" title={PUSH_COPY.settingsRow}
    variant={push.permission ? 'navigation' : 'value'}
    value={push.permission ? pushSettingsValue(push.permission) : 'Checking permission…'}
    onPress={push.permission ? push.onPress : undefined} />;
}
