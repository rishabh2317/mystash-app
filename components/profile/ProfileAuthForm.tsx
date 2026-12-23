import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { SignedOutLanding } from '@/components/status/SignedOutLanding';
import { artLayout } from '@/src/ui/artwork';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, UIManager, View, useWindowDimensions } from 'react-native';
import { AuthField, AuthIntro, AuthPanel } from './AuthLayout';

import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { AUTH_COPY } from '@/src/auth/authErrors';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import { surfaceShadow } from '@/src/theme/tokens';

const WELCOME_HERO = require('../../assets/images/auth_screen_signed_out_hero.png');
const FORM_HERO = require('../../assets/images/auth_screen_hero.png');

/** Intrinsic PNG size and opaque artwork bounds (alpha > 0). */
const WELCOME_ART = {
  width: 1024,
  height: 1536,
  visLeft: 36,
  visTop: 210,
  visWidth: 968,
  visHeight: 1226,
} as const;

const FORM_ART = {
  width: 1245,
  height: 1263,
  visLeft: 153,
  visTop: 146,
  visWidth: 1025,
  visHeight: 1019,
} as const;

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export type ProfileAuthMode = 'signin' | 'signup';
export type ProfileAuthStep = 'welcome' | 'form';

type Props = {
  step: ProfileAuthStep;
  onOpenMode: (mode: ProfileAuthMode) => void;
  authMode: ProfileAuthMode;
  onChangeMode: (mode: ProfileAuthMode) => void;
  name: string;
  onChangeName: (value: string) => void;
  onChangeUsername: (value: string) => void;
  email: string;
  onChangeEmail: (value: string) => void;
  password: string;
  onChangePassword: (value: string) => void;
  confirmPassword: string;
  onChangeConfirmPassword: (value: string) => void;
  submitting: boolean;
  onSubmit: () => void;
  onGoogle: () => void;
  onForgotPassword: () => void;
};

function animateAuthStep() {
  LayoutAnimation.configureNext({
    duration: 280,
    create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
    update: { type: LayoutAnimation.Types.easeInEaseOut },
    delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
  });
}

/**
 * Signed-out Profile authentication. Presentation only — parents own
 * submit, Google, and password-reset destinations.
 */
export function ProfileAuthForm({
  step,
  onOpenMode,
  authMode,
  onChangeMode,
  name,
  onChangeName,
  onChangeUsername,
  email,
  onChangeEmail,
  password,
  onChangePassword,
  confirmPassword,
  onChangeConfirmPassword,
  submitting,
  onSubmit,
  onGoogle,
  onForgotPassword,
}: Props) {
  if (step === 'welcome') {
    return (
      <WelcomeState
        onOpenMode={(mode) => {
          animateAuthStep();
          onOpenMode(mode);
        }}
      />
    );
  }

  return (
    <FormState
      authMode={authMode}
      onChangeMode={onChangeMode}
      name={name}
      onChangeName={onChangeName}
      onChangeUsername={onChangeUsername}
      email={email}
      onChangeEmail={onChangeEmail}
      password={password}
      onChangePassword={onChangePassword}
      confirmPassword={confirmPassword}
      onChangeConfirmPassword={onChangeConfirmPassword}
      submitting={submitting}
      onSubmit={onSubmit}
      onGoogle={onGoogle}
      onForgotPassword={onForgotPassword}
    />
  );
}

function WelcomeState({ onOpenMode }: { onOpenMode: (mode: ProfileAuthMode) => void }) {
  return <SignedOutLanding source={WELCOME_HERO} bounds={WELCOME_ART}
    title={AUTH_COPY.landingHeadline} body={AUTH_COPY.landingBody}
    onSignIn={() => onOpenMode('signin')}
    secondary={{ label: AUTH_COPY.landingSignUpTitle, onPress: () => onOpenMode('signup') }}
    footer={<TermsLine />} />;
}

function FormState({
  authMode,
  onChangeMode,
  name,
  onChangeName,
  onChangeUsername,
  email,
  onChangeEmail,
  password,
  onChangePassword,
  confirmPassword,
  onChangeConfirmPassword,
  submitting,
  onSubmit,
  onGoogle,
  onForgotPassword,
}: Omit<Props, 'step' | 'onOpenMode'>) {
  const tokens = useThemeTokens();
  const signup = authMode === 'signup';
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const viewport = useWindowDimensions();
  const {width} = viewport;
  const {compact, stack} = responsiveLayout(viewport);
  const formHeroBox = Math.min(96, width * (compact ? 0.16 : 0.21));
  const formHeroImg = artLayout(FORM_ART, { width: formHeroBox, height: formHeroBox });

  const onEmailChange = (value: string) => {
    onChangeEmail(value);
    const fromEmail = usernameFromEmail(value);
    if (fromEmail) onChangeUsername(fromEmail);
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          width: '100%', maxWidth: 520, alignSelf: 'center',
          paddingHorizontal: tokens.space.screenGutter,
          paddingTop: tokens.space.xs,
          paddingBottom: tokens.space.xl,
          gap: tokens.space.md,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <AuthIntro
          title={signup ? AUTH_COPY.formSignUpTitle : AUTH_COPY.formSignInTitle}
          body={signup ? AUTH_COPY.welcomeSignUp : AUTH_COPY.formSignInBody}
          artwork={
            <View style={{ width: formHeroBox, height: formHeroBox }}>
              <Image source={FORM_HERO} resizeMode="contain" accessibilityIgnoresInvertColors
                style={formHeroImg} />
            </View>
          }
        />
        <AuthPanel>
          <View
            style={{
              flexDirection: stack ? 'column' : 'row',
              backgroundColor: tokens.color.surfaceSubtle,
              borderRadius: tokens.radius.md,
              padding: tokens.space.xxs,
              gap: tokens.space.xxs,
            }}
            accessibilityRole="tablist"
          >
            <ModeSegment
              label={AUTH_COPY.signIn}
              selected={!signup}
              disabled={submitting}
              onPress={() => onChangeMode('signin')}
            />
            <ModeSegment
              label={AUTH_COPY.createAccount}
              selected={signup}
              disabled={submitting}
              onPress={() => onChangeMode('signup')}
            />
          </View>

          {signup ? (
            <AuthField
              label={AUTH_COPY.displayName}
              value={name}
              onChangeText={onChangeName}
              placeholder={AUTH_COPY.displayNamePlaceholder}
              icon="person-outline"
              autoCapitalize="words"
              autoComplete="name"
              editable={!submitting}
            />
          ) : null}

          <AuthField
            label={AUTH_COPY.email}
            value={email}
            onChangeText={onEmailChange}
            placeholder={signup ? AUTH_COPY.emailPlaceholderSignUp : AUTH_COPY.emailPlaceholderSignIn}
            icon="mail-outline"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            editable={!submitting}
          />

          <View style={{ gap: tokens.space.xs }}>
            <AuthField
              label={AUTH_COPY.password}
              value={password}
              onChangeText={onChangePassword}
              placeholder={
                signup ? AUTH_COPY.passwordPlaceholderSignUp : AUTH_COPY.passwordPlaceholderSignIn
              }
              icon="lock-closed-outline"
              secureTextEntry={!passwordVisible}
              autoComplete={signup ? 'new-password' : 'password'}
              editable={!submitting}
              trailing={
                <Pressable
                  onPress={() => setPasswordVisible((visible) => !visible)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={
                    passwordVisible ? AUTH_COPY.hidePassword : AUTH_COPY.showPassword
                  }
                >
                  <Ionicons
                    name={passwordVisible ? 'eye-off-outline' : 'eye-outline'}
                    size={ICON.inline}
                    color={tokens.color.textMuted}
                  />
                </Pressable>
              }
            />
            {!signup ? (
              <Pressable
                onPress={onForgotPassword}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel={AUTH_COPY.forgotPassword}
                style={{ alignSelf: 'flex-end', paddingVertical: tokens.space.xxs }}
              >
                <Text style={typeStyle(tokens, 'link')}>{AUTH_COPY.forgotPassword}</Text>
              </Pressable>
            ) : null}
          </View>

          {signup ? (
            <AuthField
              label={AUTH_COPY.confirmPassword}
              value={confirmPassword}
              onChangeText={onChangeConfirmPassword}
              placeholder={AUTH_COPY.confirmPasswordPlaceholder}
              icon="lock-closed-outline"
              secureTextEntry={!confirmVisible}
              autoComplete="new-password"
              editable={!submitting}
              trailing={
                <Pressable
                  onPress={() => setConfirmVisible((visible) => !visible)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={
                    confirmVisible ? AUTH_COPY.hidePassword : AUTH_COPY.showPassword
                  }
                >
                  <Ionicons
                    name={confirmVisible ? 'eye-off-outline' : 'eye-outline'}
                    size={ICON.inline}
                    color={tokens.color.textMuted}
                  />
                </Pressable>
              }
            />
          ) : null}

          <ActionButton
            variant="filled"
            label={signup ? AUTH_COPY.createAccount : AUTH_COPY.signIn}
            onPress={onSubmit}
            pending={submitting}
            disabled={submitting}
          />

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm }}>
            <View style={[styles.rule, { backgroundColor: tokens.color.divider }]} />
            <Text style={typeStyle(tokens, 'tileMeta')}>or</Text>
            <View style={[styles.rule, { backgroundColor: tokens.color.divider }]} />
          </View>

          <ActionButton
            variant="outlinePrimary"
            label={AUTH_COPY.continueGoogle}
            leadingImage={require('@/assets/merchants/google.png')}
            onPress={onGoogle}
            disabled={submitting}
          />
        </AuthPanel>

        <TermsLine />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TermsLine() {
  const tokens = useThemeTokens();
  return (
    <Text style={[typeStyle(tokens, 'bodyMuted'), { textAlign: 'center' }]}>
      {AUTH_COPY.termsLead}{' '}
      <Text style={typeStyle(tokens, 'link')}>{AUTH_COPY.terms}</Text>
      {' and '}
      <Text style={typeStyle(tokens, 'link')}>{AUTH_COPY.privacyPolicy}</Text>
      .
    </Text>
  );
}

function ModeSegment({
  label,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const tokens = useThemeTokens();
  const {stack} = responsiveLayout(useWindowDimensions());
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="tab"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={label}
      style={{
        flex: stack ? 0 : 1,
        minHeight: MIN_TOUCH_TARGET,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: tokens.radius.md,
        ...(selected ? surfaceShadow(tokens, 'card') : {}),
        backgroundColor: selected ? tokens.color.surfaceRaised : 'transparent',
        paddingVertical: tokens.space.xs,
        paddingHorizontal: tokens.space.xxs,
      }}
    >
      <Text
        style={{
          fontFamily: tokens.fontFamily.semibold,
          fontSize: tokens.fontSize.caption,
          lineHeight: tokens.lineHeight.caption,
          textAlign: 'center',
          color: selected ? tokens.color.primary : tokens.color.textMuted,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function usernameFromEmail(email: string): string {
  return email.trim().split('@')[0]?.replace(/[^a-zA-Z0-9._]/g, '').slice(0, 30) ?? '';
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rule: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
});
