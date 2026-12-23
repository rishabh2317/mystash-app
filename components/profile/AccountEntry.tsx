import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { ActionButton } from '@/components/ui/ActionButton';
import { Ionicons } from '@expo/vector-icons';
import { ICON } from '@/src/theme/controls';
import { AuthIntro } from './AuthLayout';
import { TopBar } from '@/components/chrome/TopBar';
import { FailureState } from '@/components/status/FailureState';
import { ProfileAuthForm, type ProfileAuthStep } from '@/components/profile/ProfileAuthForm';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { AUTH_COPY } from '@/src/auth/authErrors';
import { MIN_PASSWORD_LENGTH, passwordMeetsPolicy } from '@/src/auth/passwordPolicy';
import { parseAuthIntent, type ProfileAuthIntentParams } from '@/src/navigation/authIntent';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { useFailureNotice } from '@/src/ui/useFailureNotice';

export function AccountEntry({params, onBack}: {params: ProfileAuthIntentParams; onBack?: () => void}) {
  const direct = !!onBack;
  const router = useRouter();
  const { tokens } = useThemeMode();
  const {user, emailVerified, pendingConfirmationEmail, signInWithEmail, signUpWithEmail, signInWithGoogle,
    resendConfirmationEmail, dismissPendingConfirmation, signOut} = useAuth();
  const {showFailure, error: authFailure, notice: failureNotice} = useFailureNotice(user?.id);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>(direct ? 'signin' : 'signup');
  const [authStep, setAuthStep] = useState<ProfileAuthStep>(direct ? 'form' : 'welcome');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const onSubmitAuth = async () => {
    if (!email.trim() || !password.trim()) {
      Alert.alert('Missing fields', 'Email and password are required.');
      return;
    }

    if (authMode === 'signup') {
      if (!name.trim() || !username.trim()) {
        Alert.alert('Missing fields', 'Full name and username are mandatory for sign up.');
        return;
      }
      if (!passwordMeetsPolicy(password)) {
        Alert.alert('Weak password', `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
        return;
      }
      if (password !== confirmPassword) {
        Alert.alert('Password mismatch', 'Password and confirm password must match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (authMode === 'signin') {
        const { error } = await signInWithEmail(email.trim(), password);
        if (error) showFailure(error);
      } else {
        const { error, needsEmailConfirmation } = await signUpWithEmail({
          fullName: name.trim(),
          username: username.trim(),
          email: email.trim(),
          password,
        });
        if (error) {
          showFailure(error);
        } else if (needsEmailConfirmation) {
          Alert.alert(AUTH_COPY.pendingTitle, AUTH_COPY.pendingBody);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const onResendConfirmation = async () => {
    setSubmitting(true);
    try {
      const { error } = await resendConfirmationEmail(email.trim() || undefined);
      if (error) showFailure(error);
      else Alert.alert(AUTH_COPY.pendingTitle, AUTH_COPY.confirmationSent);
    } finally {
      setSubmitting(false);
    }
  };

  const onGoogleSignIn = async () => {
    setSubmitting(true);
    try {
      const authIntent = parseAuthIntent(params);
      const { error } = await signInWithGoogle({ authIntent });
      if (error && error !== 'Google sign in canceled.') {
        showFailure(error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if ((pendingConfirmationEmail && !user) || (user && !emailVerified)) {
    return (
      <View style={[styles.screen, {backgroundColor: tokens.color.canvas}]}>
        <TopBar mode="page" title={direct ? (authMode === 'signin' ? AUTH_COPY.signIn : AUTH_COPY.createAccount) : 'Profile'} showBag={false} />
        <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 520, alignSelf: 'center',
          padding: tokens.space.screenGutter, gap: tokens.space.md }}>
          <AuthIntro title={AUTH_COPY.pendingTitle} body={AUTH_COPY.pendingBody}
            artwork={<Ionicons name="mail-open-outline" size={ICON.empty} color={tokens.color.primary} />} />
          <ActionButton label={submitting ? 'Sending…' : AUTH_COPY.resend}
            onPress={() => void onResendConfirmation()} pending={submitting} wrapLabel />
          <ActionButton variant="quiet" label="Use a different email" wrapLabel
            onPress={() => {
              void dismissPendingConfirmation();
              if (user) void signOut();
            }} />
        </ScrollView>
      </View>
    );
  }

  if (!user) {
    return (
      <View style={[styles.screen, { backgroundColor: tokens.color.canvasSoft }]}>
        <TopBar
          mode="page"
          title={direct ? (authMode === 'signin' ? AUTH_COPY.signIn : AUTH_COPY.createAccount) : 'Profile'}
          showBag={false}
          showBack={authStep === 'form'}
          onBack={direct ? onBack : () => setAuthStep('welcome')}
        />
        {(authFailure === AUTH_COPY.invalidCredentials || failureNotice) && <View style={{ paddingHorizontal: tokens.space.md, marginBottom: tokens.space.xs }}>
          {authFailure === AUTH_COPY.invalidCredentials ? <FailureState error={authFailure} variant="inline"
          title="Couldn’t sign in" message="Check your email and password, or reset your password."
          actionLabel="Reset password" onRetry={() => router.push('/auth/forgot-password' as Href)}/> : failureNotice}
        </View>}
        <ProfileAuthForm
          step={authStep}
          onOpenMode={(mode) => {
            setAuthMode(mode);
            setAuthStep('form');
          }}
          authMode={authMode}
          onChangeMode={setAuthMode}
          name={name}
          onChangeName={setName}
          onChangeUsername={setUsername}
          email={email}
          onChangeEmail={setEmail}
          password={password}
          onChangePassword={setPassword}
          confirmPassword={confirmPassword}
          onChangeConfirmPassword={setConfirmPassword}
          submitting={submitting}
          onSubmit={() => void onSubmitAuth()}
          onGoogle={() => void onGoogleSignIn()}
          onForgotPassword={() => router.push('/auth/forgot-password' as Href)}
        />
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  screen: {flex: 1},
});
