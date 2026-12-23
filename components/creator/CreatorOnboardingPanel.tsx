import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { CreatorCardRings } from './CreatorCardRings';
import { MerchantBadges } from '@/components/commerce/MerchantBadges';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useRef, useState } from 'react';
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ui/ActionButton';
import { ActionChoiceRow } from '@/components/ui/ActionChoiceRow';
import { FormSheet } from '@/components/ui/FormSheet';
import { Text } from '@/components/ui/Text';
import { TextInput } from '@/components/ui/TextInput';
import { StatusBlock } from '@/components/status/StatusBlock';
import { useCreatorOnboarding } from '@/src/hooks/useCreatorOnboarding';
import { METRICS, CREATOR_PAGE_COLORS, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { pickProviderAccount, providerStatusLabel } from '@/src/ui/connectedAccounts';
import { CREATOR_ONBOARDING_BIO_MAX } from '@/src/ui/creatorOnboarding';
import {
  COFFEE_RUN,
  CreatorSampleHero,
  SAMPLE_ITEMS,
  SampleThumbnail,
  type SampleTag,
} from './CreatorSampleHero';

const titles = {
  sample: 'The coffee run',
  details: 'About you',
  social: 'Link your socials',
  youtube: 'YouTube channel',
  exit: 'Finish later?',
} as const;
type Sheet = keyof typeof titles;

export function CreatorOnboardingPanel({ onStudio, onExit }: { onStudio(): void; onExit(): void }) {
  const t = useThemeTokens();
  const viewport = useWindowDimensions();
  const {textWidth, wide} = responsiveLayout(viewport);
  const narrowCard = textWidth < 390;
  const avatarSize = narrowCard ? 36 : 48;
  const c = PRIMARY_ACTION_COLORS[t.mode];
  const flow = useCreatorOnboarding(onStudio);
  const { me, draft, step, busy, error } = flow;
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [selected, setSelected] = useState<SampleTag | null>(null);
  const nameInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const closeSheet = () => {
    if (!busy) {
      Keyboard.dismiss();
      setSheet(null);
    }
  };
  const exit = () => {
    if (!busy) void flow.leave(onExit);
  };
  const back = () => {
    if (busy) return;
    if (sheet) {
      closeSheet();
      return;
    }
    Keyboard.dismiss();
    if (step === 'profile') flow.setStep('welcome');
    else exit();
  };
  const backAction = useRef(back);
  backAction.current = back;
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        backAction.current();
        return true;
      });
      return () => sub.remove();
    }, []),
  );
  const open = (next: Sheet) => {
    Keyboard.dismiss();
    setSheet(next);
  };
  const start = () => {
    closeSheet();
    flow.start();
  };
  if (flow.loading) return <StatusBlock kind="loading" message="Loading creator setup…" fill />;
  if (!me)
    return (
      <StatusBlock
        kind="error"
        title="Could not load creator setup"
        message={error}
        actionLabel="Try again"
        onAction={flow.retry}
        fill
      />
    );
  if (me.creatorStatus === 'SUSPENDED')
    return (
      <StatusBlock
        kind="empty"
        title="Creator Studio is unavailable"
        message="Creator access is suspended on this account."
        actionLabel="Go back"
        onAction={onExit}
        fill
      />
    );

  const account = pickProviderAccount(flow.connected, 'youtube');
  const youtubeEnabled = !!flow.connected?.providers.youtube.linkingEnabled;
  const youtubeActive = account?.status === 'active';
  const handle = '@' + me.username.replace(/^@/, '');
  const body = typeStyle(t, 'bodyMuted');
  const label = typeStyle(t, 'tileTitle');
  const heading = typeStyle(t, 'displayTitle');
  const inputStyle = {
    ...typeStyle(t, 'body'),
    minHeight: 48,
    backgroundColor: t.color.surfaceSubtle,
    borderWidth: t.stroke.thin,
    borderColor: t.color.border,
    borderRadius: t.radius.md,
    paddingHorizontal: t.space.sm,
    paddingVertical: t.space.xs,
  };
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: t.space.sm };
  const colors = CREATOR_PAGE_COLORS[t.mode];
  const box = {
    borderRadius: t.radius.xl,
    backgroundColor: c.tint,
    padding: t.space.md,
    gap: t.space.sm,
  };
  const primary = (text: string, act: () => void, pending = false) => (
    <ActionButton
      label={text}
      variant="filled"
      minTouchHeight={48}
      wrapLabel
      pending={pending}
      disabled={busy}
      trailingIcon={pending ? undefined : 'arrow-forward'}
      onPress={act}
    />
  );
  const quiet = (text: string, act: () => void) => (
    <ActionButton label={text} variant="quiet" minTouchHeight={44} disabled={busy} onPress={act} />
  );
  const iconButton = (name: 'close-outline' | 'chevron-back-outline', text: string, act: () => void) => (
    <Pressable
      accessibilityLabel={text}
      accessibilityRole="button"
      disabled={busy}
      onPress={act}
      style={styles.icon}
    >
      <Ionicons name={name} size={ICON.navigation} color={t.color.icon} />
    </Pressable>
  );
  const avatar = draft.photo ? (
    <Image source={{ uri: draft.photo }} style={[styles.avatar, { width: avatarSize, height: avatarSize, borderRadius: t.radius.pill }]} />
  ) : (
    <View style={[styles.avatar, { width: avatarSize, height: avatarSize, borderRadius: t.radius.pill, backgroundColor: colors.avatar }]}>
      <Text style={[typeStyle(t, 'identityTitle'), { color: colors.avatarInk }]}>
        {Array.from(draft.name.trim() || me.username)[0]?.toUpperCase()}
      </Text>
    </View>
  );
  const profileCard = (
    <View
      style={[
        box,
        row,
        { overflow: 'hidden', borderRadius: t.radius.card, padding: narrowCard ? t.space.xs : t.space.sm, gap: narrowCard ? t.space.xxs : t.space.xs, backgroundColor: colors.pass },
      ]}
    >
      <CreatorCardRings color={colors.passRing} />
      {avatar}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[typeStyle(t, 'cta'), { color: colors.name }]}>
          {draft.name.trim() || 'Your name'}
        </Text>
        <Text numberOfLines={1} style={[typeStyle(t, 'caption'), { color: colors.handle }]}>
          {handle}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        accessibilityState={{ disabled: busy, busy: flow.uploadingPhoto }}
        onPress={() => {
          Keyboard.dismiss();
          void flow.photo();
        }}
        style={{
          minHeight: 44,
          maxWidth: '44%',
          flexDirection: 'row',
          alignItems: 'center',
          gap: t.space.xxs,
          justifyContent: 'center',
          borderRadius: t.radius.md,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.outline,
          paddingHorizontal: narrowCard ? t.space.xs : t.space.sm,
        }}
      >
        <Ionicons name="cloud-upload-outline" size={ICON.compact} color={colors.name} accessible={false} />
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[narrowCard ? typeStyle(t, 'caption') : label, { flexShrink: 1, color: colors.name, textAlign: 'center' }]}>
          {flow.uploadingPhoto ? 'Uploading…' : draft.photo ? 'Change Photo' : 'Profile photo'}
        </Text>
      </Pressable>
    </View>
  );
  const errorText = (message: string) =>
    message ? (
      <Text accessibilityLiveRegion="polite" style={[body, { color: t.color.danger }]}>
        {message}
      </Text>
    ) : null;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.color.canvas }}>
      <StatusBar style={t.mode === 'nebula' ? 'light' : 'dark'} />
      <KeyboardAvoidingView
        style={styles.frame}
        behavior={Platform.OS === 'android' ? 'height' : 'padding'}
      >
        <View style={[row, { paddingHorizontal: t.space.md, minHeight: 52 }]}>
          {step === 'profile' ? iconButton('chevron-back-outline', 'Go back', back) : null}
          <Image
            source={require('../../public/home/media/favicon-orb.png')}
            contentFit="contain"
            style={{ width: 32, height: 32 }}
            accessible={false}
          />
          <Text accessibilityRole="header" style={[typeStyle(t, 'cta'), { flex: 1 }]}>
            {step === 'profile' ? 'Creator page' : 'Creator Studio'}
          </Text>
          {step !== 'ready' &&
            iconButton('close-outline', 'Close setup', () =>
              step === 'profile' ? open('exit') : exit(),
            )}
        </View>
        <ScrollView
          key={step}
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: t.space.lg, gap: t.space.md }}
        >
          {step === 'welcome' && (
            <>
              <CreatorSampleHero
                onSelect={(tag) => {
                  setSelected(tag);
                  open('sample');
                }}
              />
              <Text accessibilityRole="header" style={heading}>
                {'Give them\nthe links.'}
              </Text>
              <Text style={body}>
                Turn videos into collections of products and places. Share them on socials.
              </Text>
              <View style={row}>
                <Ionicons name="link-outline" size={ICON.compact} color={c.ink} />
                <Text style={[typeStyle(t, 'caption'), { color: c.ink, flex: 1 }]}>
                  Earn commissions with your own affiliate links.
                </Text>
              </View>
            </>
          )}
          {step === 'profile' && (
            <>
              <Text accessibilityRole="header" style={heading}>
                {'Put your name\non it.'}
              </Text>
              <Text style={body}>This is the profile shoppers see on your collections.</Text>
              {profileCard}
              <View style={{ gap: t.space.xs }}>
                <Text style={label}>Display name</Text>
                <TextInput
                  ref={nameInput}
                  accessibilityLabel="Display name"
                  maxLength={60}
                  autoCapitalize="words"
                  returnKeyType="done"
                  editable={!busy}
                  value={draft.name}
                  onChangeText={(name) => flow.edit({ name })}
                  style={inputStyle}
                />
              </View>
              <View style={{ gap: t.space.xs }}>
                <ActionChoiceRow
                  title="About you"
                  body={
                    draft.bio
                      ? 'Edit your introduction'
                      : 'Optional · tell shoppers what you love to share'
                  }
                  icon="person-outline"
                  disabled={busy}
                  onPress={() => open('details')}
                />
                <ActionChoiceRow
                  title="Link your socials"
                  body={
                    youtubeActive ? 'Edit linked accounts' : 'Optional · connect your YouTube channel'
                  }
                  icon="link-outline"
                  disabled={busy}
                  onPress={() => {
                    if (!flow.connected) void flow.refreshConnections();
                    open('social');
                  }}
                />
              </View>
            </>
          )}
          {step === 'ready' && (
            <>
              <View
                style={[
                  box,
                  {
                    overflow: 'hidden',
                    borderRadius: t.radius.feature,
                    gap: 0,
                    backgroundColor: colors.ready,
                    paddingVertical: wide ? 22 : 19,
                    paddingHorizontal: wide ? 19 : 16,
                  },
                ]}
              >
                <CreatorCardRings ready color={colors.readyRing} />
                <View
                  style={{
                    width: 39,
                    height: 39,
                    borderRadius: t.radius.compact,
                    backgroundColor: colors.mark,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 17,
                  }}
                >
                  <Ionicons name="checkmark" size={ICON.inline} color={colors.check} />
                </View>
                <Text
                  accessibilityRole="header"
                  style={[heading, { fontSize: METRICS.fontSize.hero, lineHeight: METRICS.lineHeight.hero, color: colors.readyInk }]}
                >
                  {'Your Studio\nis open.'}
                </Text>
                <Text style={[body, { marginTop: METRICS.space.controlInset, color: colors.readyBody }]}>
                  {handle} is ready to start a collection.
                </Text>
              </View>
              <View
                style={{
                  borderRadius: t.radius.xl,
                  borderColor: t.color.border,
                  borderWidth: t.stroke.thin,
                  overflow: 'hidden',
                }}
              >
                <Image
                  source={COFFEE_RUN}
                  style={{ height: wide ? 155 : 132, width: '100%' }}
                  contentFit="cover"
                  contentPosition={{ top: '35%', left: '50%' }}
                />
                <View style={{ padding: t.space.md, gap: t.space.xs }}>
                  <Text style={typeStyle(t, 'identityTitle')}>Start with a video</Text>
                  <Text style={body}>
                    Tag what you featured, then publish your collection when it’s ready.
                  </Text>
                </View>
              </View>
            </>
          )}
        </ScrollView>
        <View
          style={{
            gap: t.space.xxs,
            paddingHorizontal: t.space.lg,
            paddingVertical: t.space.xs,
            borderTopWidth: t.stroke.thin,
            borderColor: t.color.divider,
          }}
        >
          {!sheet && errorText(error)}
          {step === 'welcome' ? (
            <>
              {primary(flow.started ? 'Resume setup' : 'Set up my creator page', start)}
              {quiet('Not now', exit)}
            </>
          ) : step === 'ready' ? (
            <>
              {primary('Create my first collection', onStudio)}
              {quiet('Later', onExit)}
            </>
          ) : (
            <>
              <View style={[row, { paddingVertical: t.space.xs }]}>
                <Ionicons name="lock-closed-outline" size={ICON.compact} color={c.ink} />
                <Text style={[typeStyle(t, 'caption'), { flex: 1 }]}>
                  Your creator page will be public. Your private Stash stays private.
                </Text>
              </View>
              {primary(
                'Open my Studio',
                () => {
                  if (!draft.name.trim()) nameInput.current?.focus();
                  else Keyboard.dismiss();
                  void flow.activate();
                },
                busy && !flow.uploadingPhoto,
              )}
            </>
          )}
        </View>
      </KeyboardAvoidingView>
      {sheet && (
        <FormSheet title={titles[sheet]} onClose={closeSheet}>
          {sheet === 'sample' && (
            <>
              <Text style={body}>
                Shoppers can see the items in your collection and where to buy them.
              </Text>
              {SAMPLE_ITEMS.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.name + ', ' + item.shops.join(', ')}
                  accessibilityState={{ selected: selected === item.id }}
                  onPress={() => setSelected(item.id)}
                  style={[
                    row,
                    {
                      padding: t.space.xs,
                      borderRadius: t.radius.md,
                      borderWidth: t.stroke.thin,
                      borderColor: selected === item.id ? c.ink : t.color.border,
                      backgroundColor: selected === item.id ? c.tint : t.color.surface,
                    },
                  ]}
                >
                  <SampleThumbnail tag={item.id} />
                  <View style={{ flex: 1 }}>
                    <Text style={label}>{item.name}</Text>
                    <Text style={body}>{item.category}</Text>
                    <MerchantBadges sources={item.shops} />
                  </View>
                  <Ionicons
                    name={selected === item.id ? 'checkmark' : 'pricetag-outline'}
                    size={ICON.inline}
                    color={c.ink}
                  />
                </Pressable>
              ))}
              {primary('Set up my creator page', start)}
            </>
          )}
          {sheet === 'details' && (
            <>
              <Text style={label}>
                Your introduction · {draft.bio.length}/{CREATOR_ONBOARDING_BIO_MAX}
              </Text>
              <TextInput
                accessibilityLabel="Your introduction"
                placeholder="What do you like to share?"
                placeholderTextColor={t.color.textMuted}
                multiline
                maxLength={CREATOR_ONBOARDING_BIO_MAX}
                value={draft.bio}
                onChangeText={(bio) => flow.edit({ bio })}
                style={[inputStyle, { minHeight: 88, textAlignVertical: 'top' }]}
              />
              {primary('Done', closeSheet)}
            </>
          )}
          {sheet === 'social' && (
            <>
              <ActionChoiceRow
                icon="logo-youtube"
                title="YouTube"
                body={
                  youtubeActive
                    ? providerStatusLabel(account, youtubeEnabled)
                    : youtubeEnabled
                      ? 'Choose your channel with Google'
                      : 'YouTube connection is currently unavailable.'
                }
                disabled={!youtubeEnabled && !youtubeActive}
                onPress={() => open('youtube')}
              />
              <ActionChoiceRow icon="logo-instagram" title="Instagram" body="Coming soon" disabled />
              {primary('Done', closeSheet)}
            </>
          )}
          {sheet === 'youtube' && (
            <>
              <Text style={body}>
                {youtubeActive
                  ? 'Disconnect this channel from your creator page.'
                  : 'Google will ask you to select your YouTube channel.'}
              </Text>
              {primary(
                youtubeActive ? 'Disconnect channel' : 'Connect YouTube',
                () => void flow.youtube(),
                busy,
              )}
              {quiet('Back to links', () => open('social'))}
            </>
          )}
          {sheet === 'exit' && (
            <>
              <Text style={body}>
                Return to Creator Studio later to finish setting up your creator page.
              </Text>
              {primary('Save and exit', exit, busy)}
              {quiet('Keep editing', closeSheet)}
            </>
          )}
          {errorText(error)}
        </FormSheet>
      )}
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  frame: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
  icon: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
