import { FailureState } from '@/components/status/FailureState';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AuthIntro, AuthField, AuthPanel } from '@/components/profile/AuthLayout';
import { ICON } from '@/src/theme/controls';

import { ActionButton } from '@/components/ui/ActionButton';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { AUTH_COPY } from '@/src/auth/authErrors';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async () => {
    if (!email.trim()) {
      setError('Enter your email.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await requestPasswordReset(email.trim());
      if (result.error) setError(result.error);
      else setSent(true);
    } finally {
      setPending(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: tokens.color.canvas }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 520, alignSelf: 'center',
        padding: tokens.space.screenGutter, paddingBottom: tokens.space.xl, gap: tokens.space.md }}
        keyboardShouldPersistTaps="handled">
        <AuthIntro title={sent ? 'Check your inbox' : 'Get a reset link'}
          body={sent ? AUTH_COPY.genericRecovery : AUTH_COPY.forgotBody}
          artwork={<Ionicons name={sent ? 'mail-open-outline' : 'mail-outline'} size={ICON.empty} color={tokens.color.primary} />} />
        {!sent && (
          <AuthPanel>
            <AuthField label={AUTH_COPY.email} value={email} onChangeText={setEmail}
              placeholder={AUTH_COPY.emailPlaceholderSignIn} icon="mail-outline"
              keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
            {error && <FailureState error={error} variant="inline" />}
            <ActionButton label={AUTH_COPY.forgotSubmit} onPress={() => void onSubmit()}
              pending={pending} disabled={pending} wrapLabel />
          </AuthPanel>
        )}
        <ActionButton label={AUTH_COPY.backToSignIn} variant="quiet"
          onPress={() => router.replace('/(tabs)/profile')} wrapLabel />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
});
