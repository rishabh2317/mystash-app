import { METRICS } from '@/src/theme/tokens';
import { FailureState } from '@/components/status/FailureState';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AuthIntro, AuthField, AuthPanel } from '@/components/profile/AuthLayout';
import { ICON } from '@/src/theme/controls';

import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { AUTH_COPY } from '@/src/auth/authErrors';
import { MIN_PASSWORD_LENGTH, passwordMeetsPolicy, passwordPolicyMessage } from '@/src/auth/passwordPolicy';
import { typeStyle } from '@/src/theme/typography';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const { session, updatePassword } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async () => {
    if (!passwordMeetsPolicy(password)) {
      setError(passwordPolicyMessage());
      return;
    }
    if (password !== confirm) {
      setError(AUTH_COPY.passwordMismatch);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await updatePassword(password);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.replace('/(tabs)/find');
    } finally {
      setPending(false);
    }
  };

  if (!session) {
    return (
      <View style={[styles.screen, styles.centered, { backgroundColor: tokens.color.canvas }]}>
        <Text style={typeStyle(tokens, 'sectionTitle')}>{AUTH_COPY.invalidLink}</Text>
        <View style={{ marginTop: METRICS.space.md, alignSelf: 'stretch', paddingHorizontal: METRICS.space.lg }}>
          <ActionButton
            label={AUTH_COPY.backToSignIn}
            onPress={() => router.replace('/(tabs)/profile')}
          />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: tokens.color.canvas }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 520, alignSelf: 'center',
        padding: tokens.space.screenGutter, paddingBottom: tokens.space.xl, gap: tokens.space.md }}
        keyboardShouldPersistTaps="handled">
        <AuthIntro title="Choose a new password"
          body={passwordPolicyMessage()}
          artwork={<Ionicons name="lock-closed-outline" size={ICON.empty} color={tokens.color.primary} />} />
        <AuthPanel>
          <AuthField label="New password" value={password} onChangeText={setPassword}
            placeholder={`New password (${MIN_PASSWORD_LENGTH}+ characters)`} icon="lock-closed-outline"
            secureTextEntry autoComplete="new-password" />
          <AuthField label={AUTH_COPY.confirmPassword} value={confirm} onChangeText={setConfirm}
            placeholder={AUTH_COPY.confirmPasswordPlaceholder} icon="lock-closed-outline"
            secureTextEntry autoComplete="new-password" />
          {error && <FailureState error={error} variant="inline" />}
          <ActionButton label={AUTH_COPY.resetSubmit} onPress={() => void onSubmit()}
            pending={pending} disabled={pending} wrapLabel />
        </AuthPanel>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  centered: { alignItems: 'center', justifyContent: 'center' },
});
