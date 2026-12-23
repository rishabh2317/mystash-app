import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import {
  checkAccountDeletion,
  requestAccountDeletion,
  type AccountDeletionStatus,
} from '@/src/services/accountDeletion';
import { appAlerts } from '@/src/ui/appAlert';
import { typeStyle } from '@/src/theme/typography';

export default function AccountDeletionScreen() {
  const { user, signOut } = useAuth();
  const { tokens } = useThemeMode();
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<AccountDeletionStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const refresh = useCallback(async () => {
    setError('');
    try {
      setStatus(await checkAccountDeletion());
    } catch {
      setError('Could not check deletion status. Please try again.');
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (!user) void refresh();
  }, [user, refresh]));

  const submit = async () => {
    if (!user || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await requestAccountDeletion(user.id);
      setStatus('pending');
      await signOut('local');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not request deletion.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const confirm = () => appAlerts.alert(
    'Permanently delete your account?',
    'You will lose access immediately. Your public profile and collections will be hidden, then your account and associated data will be deleted.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: () => void submit() },
    ],
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: tokens.color.canvas }}
      contentContainerStyle={{ padding: tokens.space.lg, paddingBottom: insets.bottom + tokens.space.xxl, gap: tokens.space.md }}>
      {status === 'completed' ? (
        <Text accessibilityRole="header" style={typeStyle(tokens, 'sectionTitle')}>Your Mystash account was deleted</Text>
      ) : status === 'pending' ? (
        <>
          <Text accessibilityRole="header" style={typeStyle(tokens, 'sectionTitle')}>Deletion in progress</Text>
          <Text style={typeStyle(tokens, 'bodyMuted')}>
            Your account access is disabled. We aim to complete deletion within 30 days. You can check the status on this device in Settings.
          </Text>
        </>
      ) : user ? (
        <>
          <Text accessibilityRole="header" style={typeStyle(tokens, 'sectionTitle')}>Delete your Mystash account</Text>
          <Text style={typeStyle(tokens, 'bodyMuted')}>
            Your account access will end and your public profile and collections will be hidden immediately.
            We aim to delete the account and associated data within 30 days, subject to legally required retention.
          </Text>
          <ActionButton variant="destructive" wrapLabel label={busy ? 'Requesting deletion…' : 'Delete account permanently'} disabled={busy} onPress={confirm} />
        </>
      ) : (
        <Text style={typeStyle(tokens, 'bodyMuted')}>No deletion status is available on this device.</Text>
      )}
      {error ? <Text accessibilityRole="alert" style={typeStyle(tokens, 'bodyMuted')}>{error}</Text> : null}
      {(!user || status === 'pending') && status !== 'completed' ? (
        <ActionButton label="Check deletion status" variant="quiet" onPress={() => void refresh()} />
      ) : null}
    </ScrollView>
  );
}
