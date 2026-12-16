import { TokenBalanceCard } from '@/components/find/TokenBalanceCard';
import { useFindTokenBalance } from '@/src/hooks/useFindTokenBalance';
import { ActionButton } from '@/components/ui/ActionButton';
import { NotificationBell } from '@/components/chrome/NotificationBell';
import { SignedOutSettings } from '@/components/settings/SignedOutSettings';
import { useFailureNotice } from '@/src/ui/useFailureNotice';
import { AnalyticsPrivacyControls } from '@/src/analytics/PrivacyControls';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActionSheetIOS,
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';

import { SettingsIdentityHeader } from '@/components/settings/SettingsIdentityHeader';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { SettingsSection } from '@/components/settings/SettingsSection';
import { useAuth } from '@/contexts/AuthContext';
import { useCommerceCountry } from '@/contexts/CommerceCountryContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { ensureMe, type UserSettingsViewModel } from '@/src/services/userApi';
import { hasAccountDeletionReceipt } from '@/src/services/accountDeletion';
import {
  connectProviderWithBrowser,
  disconnectConnectedAccount,
  healthCheckConnectedAccount,
  listConnectedAccounts,
  reauthProviderWithBrowser,
  type ConnectedAccountProvider,
  type ConnectedAccountsSnapshot,
} from '@/src/services/connectedAccountsApi';
import { pickProviderAccount, providerStatusLabel, shouldShowConnectedProvider } from '@/src/ui/connectedAccounts';
import {
  SETTINGS_COPY,
  SHOPPING_COUNTRY_OPTIONS,
  settingsAppearanceValue,
  settingsCreatorStatusLabel,
  settingsCurateCopy,
  settingsIdentityDisplayName,
  settingsShoppingCountryValue,
} from '@/src/ui/settingsHub';
import { useUnreadNotifications } from '@/src/hooks/useUnreadNotifications';
import { NOTIFICATIONS_HREF } from '@/src/notifications/linking';
import { PushPermissionRow } from '@/components/settings/PushPermissionRow';
import { NOTIFICATIONS_COPY, unreadBadgeLabel } from '@/src/ui/notificationsInbox';

function SettingsTokenCard({ owner, onPress }: { owner: string; onPress: () => void }) {
  const { balance, failed, refresh } = useFindTokenBalance(owner);
  const { tokens } = useThemeMode();
  if (failed) return <ActionButton label="Balance unavailable. Retry" variant="quiet" onPress={refresh} />;
  if (!balance) return <ActivityIndicator accessibilityLabel="Loading balance" color={tokens.color.primary} />;
  return balance.enabled ? <TokenBalanceCard balance={balance} onPress={onPress} /> : null;
}

export default function SettingsScreen() {
  const router = useRouter();
  const { tokens, isLight, toggleTheme } = useThemeMode();
  const { user, loading, signOut } = useAuth();
  const {showFailure,notice:failureNotice}=useFailureNotice(user?.id);
  const { snapshot, setManualCountry, enableAutomaticLocation, refresh } = useCommerceCountry();
  const notifications = useUnreadNotifications();
  const [me, setMe] = useState<UserSettingsViewModel | null>(null);
  const [hasDeletionReceipt, setHasDeletionReceipt] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    if (!user) void hasAccountDeletionReceipt().then((present) => {
      if (active) setHasDeletionReceipt(present);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [user]));
  const [countryBusy, setCountryBusy] = useState(false);
  const [connected, setConnected] = useState<ConnectedAccountsSnapshot | null>(null);
  const [connectedBusy, setConnectedBusy] = useState(false);

  type SettingsGroup = 'preferences' | 'creator' | 'account' | 'administration';
  const [expanded, setExpanded] = useState<Record<SettingsGroup, boolean>>({
    preferences: true, creator: true, account: true, administration: true,
  });
  const toggleGroup = (group: SettingsGroup) => {
    setExpanded(current => ({ ...current, [group]: !current[group] }));
  };

  const refreshConnected = async () => {
    if (!user) {
      setConnected(null);
      return;
    }
    try {
      setConnected(await listConnectedAccounts());
    } catch (error) {
      showFailure(error);
    }
  };

  useFocusEffect(useCallback(() => {
    if (!user || loading) {
      setMe(null);
      setConnected(null);
      return;
    }
    let cancelled = false;
    ensureMe()
      .then((next) => {
        if (!cancelled) setMe(next);
      })
      .catch((error) => {
        if (!cancelled) showFailure(error);
      });
    listConnectedAccounts()
      .then((snap) => {
        if (!cancelled) setConnected(snap);
      })
      .catch((error) => {
        if (!cancelled) showFailure(error);
      });
    return () => {
      cancelled = true;
    };
  }, [user, loading, showFailure]));

  useEffect(() => {
    if (!snapshot?.country || !me) return;
    if (me.country === snapshot.country && me.countrySource === snapshot.countrySource) return;
    setMe((current) =>
      current
        ? {
            ...current,
            country: snapshot.country,
            countrySource: snapshot.countrySource,
          }
        : current,
    );
  }, [snapshot, me]);

  const profileHandle = useMemo(() => {
    if (!user) return '';
    return me?.username || (user.user_metadata?.username as string) || user.email?.split('@')[0] || 'user';
  }, [user, me?.username]);

  const profileDisplayName = useMemo(
    () =>
      settingsIdentityDisplayName({
        displayName: me?.displayName,
        username: profileHandle,
        fullName:
          (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name) ||
          (typeof user?.user_metadata?.name === 'string' && user.user_metadata.name) ||
          null,
      }),
    [me?.displayName, profileHandle, user?.user_metadata?.full_name, user?.user_metadata?.name],
  );

  const curateCopy = settingsCurateCopy(me?.creatorStatus);
  const showAnalytics = Boolean(me && me.creatorStatus !== 'NONE');
  const shoppingCountryValue = settingsShoppingCountryValue({
    country: snapshot?.country ?? me?.country,
    countrySource: snapshot?.countrySource ?? me?.countrySource,
  });

  const youtubeAccount = pickProviderAccount(connected, 'youtube');
  const instagramAccount = pickProviderAccount(connected, 'instagram');
  const showYouTube = shouldShowConnectedProvider(
    connected?.providers.youtube?.linkingEnabled ?? false,
    youtubeAccount,
  );
  const showInstagram = shouldShowConnectedProvider(
    connected?.providers.instagram?.linkingEnabled ?? false,
    instagramAccount,
  );

  const onPickShoppingCountry = () => {
    const applyManual = async (code: string) => {
      setCountryBusy(true);
      try {
        await setManualCountry(code);
        await refresh();
      } catch (e) {
        showFailure(e);
      } finally {
        setCountryBusy(false);
      }
    };
    const applyLocation = async () => {
      setCountryBusy(true);
      try {
        await enableAutomaticLocation();
        await refresh();
      } catch (e) {
        showFailure(e);
      } finally {
        setCountryBusy(false);
      }
    };

    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [
            'Cancel',
            SETTINGS_COPY.shoppingCountryUseLocation,
            ...SHOPPING_COUNTRY_OPTIONS.map((row) => row.label),
          ],
          cancelButtonIndex: 0,
        },
        (index) => {
          if (index === 1) void applyLocation();
          else if (index > 1) {
            const option = SHOPPING_COUNTRY_OPTIONS[index - 2];
            if (option) void applyManual(option.code);
          }
        },
      );
      return;
    }

    Alert.alert(SETTINGS_COPY.shoppingCountry, SETTINGS_COPY.shoppingCountryHint, [
      { text: 'Cancel', style: 'cancel' },
      { text: SETTINGS_COPY.shoppingCountryUseLocation, onPress: () => void applyLocation() },
      ...SHOPPING_COUNTRY_OPTIONS.map((row) => ({
        text: row.label,
        onPress: () => void applyManual(row.code),
      })),
    ]);
  };

  const onConnectedProviderPress = (provider: ConnectedAccountProvider) => {
    const linkingEnabled = connected?.providers[provider]?.linkingEnabled ?? false;
    const account = pickProviderAccount(connected, provider);
    const title =
      provider === 'youtube' ? SETTINGS_COPY.connectedYouTube : SETTINGS_COPY.connectedInstagram;

    if (!linkingEnabled && !account) return;

    const run = async (action: 'connect' | 'disconnect' | 'reauth' | 'health') => {
      setConnectedBusy(true);
      try {
        if (action === 'connect') {
          await connectProviderWithBrowser(provider);
        } else if (action === 'disconnect' && account) {
          await disconnectConnectedAccount(account.id);
        } else if (action === 'reauth' && account) {
          await reauthProviderWithBrowser(account.id);
        } else if (action === 'health' && account) {
          await healthCheckConnectedAccount(account.id);
        }
        await refreshConnected();
      } catch (e) {
        showFailure(e);
      } finally {
        setConnectedBusy(false);
      }
    };

    const options: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [
      { text: 'Cancel', style: 'cancel' },
    ];
    if (linkingEnabled && (!account || account.status === 'disconnected')) {
      options.push({
        text: SETTINGS_COPY.connectedConnect,
        onPress: () => void run('connect'),
      });
    } else if (account) {
      if (account.status === 'needs_reauth' && linkingEnabled) {
        options.push({
          text: SETTINGS_COPY.connectedReauth,
          onPress: () => void run('reauth'),
        });
      }
      if (linkingEnabled) {
        options.push({
          text: SETTINGS_COPY.connectedCheck,
          onPress: () => void run('health'),
        });
      }
      options.push({
        text: SETTINGS_COPY.connectedDisconnect,
        style: 'destructive',
        onPress: () => void run('disconnect'),
      });
    }
    Alert.alert(title, SETTINGS_COPY.connectedAccountsHint, options);
  };

  const onCreatorPress = () => {
    if (me?.creatorStatus === 'SUSPENDED') return;
    if (me?.creatorStatus === 'ACTIVE') {
      router.push('/(tabs)/create');
      return;
    }
    router.push('/settings/creator-onboarding');
  };

  if (loading) {
    return (
      <View style={[styles.screen, { backgroundColor: tokens.color.canvas }]}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={tokens.color.primary} />
        </View>
      </View>
    );
  }

  if (!user) {
    return (
      <View style={[styles.screen, { backgroundColor: tokens.color.canvas }]}>
        <SignedOutSettings onSignIn={()=>router.replace('/(tabs)/profile')}
          onPrivacy={()=>router.push('/settings/privacy' as Href)} onTerms={()=>router.push('/settings/terms' as Href)}>
          <AnalyticsPrivacyControls />
          {hasDeletionReceipt ? (
            <SettingsRow variant="navigation" icon="trash-outline" title="Account deletion status"
              onPress={() => router.push('/settings/account-deletion' as Href)} />
          ) : null}
        </SignedOutSettings>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: tokens.color.canvas }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: tokens.space.md,
            paddingTop: tokens.space.sm,
            paddingBottom: tokens.space.xxl,
            gap: tokens.space.sectionGap,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {failureNotice}
        <SettingsIdentityHeader
          displayName={profileDisplayName}
          username={profileHandle}
          email={user.email ?? me?.emailMirrored}
          avatarUrl={me?.avatarUrl}
          onEditProfile={() => router.push('/settings/edit-profile')}
        />

        <View style={{ gap: tokens.space.sm }}>
          <SettingsTokenCard key={user.id} owner={user.id} onPress={() => router.push('/token-activity')} />
          {user.app_metadata?.mystash_token_admin===true?<SettingsSection title="Administration"
            disclosure={{ icon: 'shield-outline', expanded: expanded.administration, onPress: () => toggleGroup('administration') }}>
            {process.env.EXPO_PUBLIC_ADMIN_ANALYTICS_ENABLED==='true'?<SettingsRow variant="navigation" title="Admin analytics" icon="stats-chart-outline" onPress={()=>router.push('/admin-analytics' as Href)}/>:null}
            <SettingsRow variant="navigation" title="Token administration" icon="wallet-outline" onPress={()=>router.push('/settings/token-admin' as Href)}/>
          </SettingsSection>:null}
          <SettingsSection title={SETTINGS_COPY.preferences}
            disclosure={{ icon: 'options-outline', expanded: expanded.preferences, onPress: () => toggleGroup('preferences') }}>
            <SettingsSection title="General">
              {notifications.enabled ? (
                  <SettingsRow
                    variant="navigation"
                    leadingIcon={<NotificationBell unread={notifications.unread.unread} />}
                    title={NOTIFICATIONS_COPY.settingsRow}
                    value={unreadBadgeLabel(notifications.unread) || null}
                    onPress={() => router.push(NOTIFICATIONS_HREF)}
                  />
              ) : null}
              {notifications.enabled ? (
                  <SettingsRow
                    variant="navigation"
                    icon="toggle-outline"
                    title={NOTIFICATIONS_COPY.prefsRow}
                    onPress={() => router.push('/settings/notifications')}
                  />
              ) : null}
              <PushPermissionRow />
              <SettingsRow
                variant="toggle"
                icon="color-palette-outline"
                title={SETTINGS_COPY.appearance}
                value={settingsAppearanceValue(isLight)}
                toggleValue={!isLight}
                onToggle={() => toggleTheme()}
              />
              <SettingsRow
                variant="navigation"
                icon="flag-outline"
                title={SETTINGS_COPY.shoppingCountry}
                value={countryBusy ? 'Updating…' : shoppingCountryValue}
                onPress={onPickShoppingCountry}
              />
            </SettingsSection>
            <AnalyticsPrivacyControls />
          </SettingsSection>

          <SettingsSection title={SETTINGS_COPY.creator}
            disclosure={{ icon: 'sparkles-outline', expanded: expanded.creator, onPress: () => toggleGroup('creator') }}>
            <SettingsRow
              variant={me?.creatorStatus === 'ACTIVE' ? 'navigation' : 'highlighted'}
              icon="sparkles-outline"
              title={curateCopy.title}
              subtitle={curateCopy.subtitle}
              value={settingsCreatorStatusLabel(me?.creatorStatus)}
              disabled={me?.creatorStatus === 'SUSPENDED'}
              onPress={onCreatorPress}
            />
            {showAnalytics ? (
              <SettingsRow
                variant="navigation"
                icon="stats-chart-outline"
                title={SETTINGS_COPY.analytics}
                onPress={() => router.push('/analytics')}
              />
            ) : null}
            {showYouTube || showInstagram ? (
              <>
                {showYouTube ? (
                  <SettingsRow
                    variant="navigation"
                    icon="logo-youtube"
                    title={SETTINGS_COPY.connectedYouTube}
                    value={
                      connectedBusy
                        ? 'Updating…'
                        : providerStatusLabel(
                            youtubeAccount,
                            connected?.providers.youtube.linkingEnabled ?? false,
                          )
                    }
                    onPress={() => onConnectedProviderPress('youtube')}
                  />
                ) : null}
                {showInstagram ? (
                  <SettingsRow
                    variant="navigation"
                    icon="logo-instagram"
                    title={SETTINGS_COPY.connectedInstagram}
                    value={
                      connectedBusy
                        ? 'Updating…'
                        : providerStatusLabel(
                            instagramAccount,
                            connected?.providers.instagram.linkingEnabled ?? false,
                          )
                    }
                    onPress={() => onConnectedProviderPress('instagram')}
                  />
                ) : null}
              </>
            ) : null}
          </SettingsSection>

          <SettingsSection title={SETTINGS_COPY.account}
            disclosure={{ icon: 'person-circle-outline', expanded: expanded.account, onPress: () => toggleGroup('account') }}>
            <SettingsRow variant="value" icon="at-outline" title={SETTINGS_COPY.username} value={`@${profileHandle}`} />
            <SettingsRow variant="value" icon="mail-outline" title={SETTINGS_COPY.email} value={user.email ?? me?.emailMirrored} />
            <SettingsRow variant="navigation" icon="create-outline" title={SETTINGS_COPY.editProfile}
              onPress={() => router.push('/settings/edit-profile')} />
            <SettingsRow variant="navigation" icon="hand-left-outline" title="Blocked accounts"
              onPress={() => router.push('/settings/blocked-accounts' as Href)} />
            <SettingsRow variant="navigation" icon="shield-checkmark-outline" title={SETTINGS_COPY.privacy}
              onPress={() => router.push('/settings/privacy' as Href)} />
            <SettingsRow
              variant="navigation"
              icon="globe-outline"
              title={SETTINGS_COPY.publicProfile}
              onPress={() => router.push(`/creator/${encodeURIComponent(profileHandle)}`)}
            />
            <SettingsRow variant="navigation" icon="options-outline" title="Privacy & data"
              onPress={() => router.push('/settings/data-preferences' as Href)} />
            <SettingsRow variant="destructive" icon="trash-outline" title="Delete account"
              onPress={() => router.push('/settings/account-deletion' as Href)} />
            <SettingsRow
              variant="destructive"
              icon="log-out-outline"
              title={SETTINGS_COPY.signOut}
              onPress={() => {
                void signOut().catch(error => showFailure(error));
              }}
            />
          </SettingsSection>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  content: {},
});
