import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, useWindowDimensions, View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { PrivateFinding } from '@/backend/src/user-import/find/contract';
import { OverflowMenu } from '@/components/chrome/OverflowMenu';
import { TopBar } from '@/components/chrome/TopBar';
import { PrivateFindImage } from '@/components/find/PrivateFindImage';
import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { findApi } from '@/src/services/findApi';
import { typeStyle } from '@/src/theme/typography';
import { safeFindUrl } from '@/src/ui/find';

export default function PrivateProductDetail() {
  const { productId } = useLocalSearchParams<{ productId: string }>();
  const { user, loading } = useAuth();
  return <SavedFind key={JSON.stringify([user?.id, productId])} productId={productId} signedIn={!!user} authLoading={loading} />;
}

function SavedFind({ productId, signedIn, authLoading }: { productId: string; signedIn: boolean; authLoading: boolean }) {
  const router = useRouter();
  const { tokens } = useThemeMode();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const [item, setItem] = useState<PrivateFinding | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState<'shop' | 'remove' | null>(null);
  const active = React.useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    if (!signedIn) return;
    let current = true;
    setStatus('loading');
    void findApi.privateFindings().then(rows => {
      if (!current) return;
      const result = rows.find(row => row.id === productId);
      setItem(result ?? null);
      setStatus(result ? 'ready' : 'missing');
    }).catch(() => { if (current) setStatus('error'); });
    return () => { current = false; };
  }, [signedIn, productId, attempt]);

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/stash');
  }

  async function openShopping() {
    setPending('shop');
    try {
      const destination = safeFindUrl((await findApi.findingShopping(productId)).url);
      if (!active.current) return;
      if (!destination) throw new Error('Missing destination');
      await Linking.openURL(destination);
    } catch {
      if (active.current) Alert.alert('Couldn’t open shopping options', 'Please try again.');
    } finally {
      if (active.current) setPending(null);
    }
  }

  function confirmRemoval() {
    Alert.alert('Remove from My Stash?', item?.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        if (!active.current) return;
        setPending('remove');
        try {
          await findApi.removeFinding(productId);
          if (active.current) goBack();
        } catch {
          if (active.current) {
            setPending(null);
            Alert.alert('Couldn’t remove this find', 'Please try again.');
          }
        }
      } },
    ]);
  }

  return <View style={{ flex: 1, backgroundColor: tokens.color.canvasSoft, paddingLeft: insets.left, paddingRight: insets.right }}>
    <TopBar mode="page" title="Saved find" showBack onBack={goBack} trailing={item && !pending ? (
      <OverflowMenu accessibilityLabel="Saved find actions" items={[{
        id: 'remove', label: 'Remove from My Stash', icon: 'trash-outline', destructive: true, onPress: confirmRemoval,
      }]} />
    ) : null} />
    <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 640, alignSelf: 'center', padding: tokens.space.md, paddingBottom: insets.bottom + tokens.space.lg, gap: tokens.space.md }}>
      {item ? <>
        <PrivateFindImage id={item.id} productId={item.id} savedFinding style={{ width: '100%', height: Math.min(300, width * 0.72, height * 0.36), borderRadius: tokens.radius.lg, overflow: 'hidden' }} />
        <View style={{ gap: tokens.space.xs }}>
          {item.brand ? <Text style={typeStyle(tokens, 'identityBrand')}>{item.brand}</Text> : null}
          <Text accessibilityRole="header" style={typeStyle(tokens, 'identityTitle')}>{item.title}</Text>
          <Text style={typeStyle(tokens, 'caption')}>Private · Saved from Find</Text>
        </View>
        <View style={{ alignItems: 'flex-start', gap: tokens.space.sm, paddingVertical: tokens.space.md, borderTopWidth: tokens.stroke.thin, borderColor: tokens.color.divider }}>
          <Text style={typeStyle(tokens, 'bodyMuted')}>Exact product unconfirmed. Check the details at the store.</Text>
          <ActionButton label="Explore shopping options" leadingIcon="search-outline" wrapLabel minTouchHeight={44} pending={pending === 'shop'} disabled={!!pending} onPress={() => void openShopping()} />
        </View>
        {item.observation?.attributes.length ? <View style={{ gap: tokens.space.sm }}>
          <Text style={typeStyle(tokens, 'sectionTitle')}>Product details</Text>
          {item.observation.attributes.map(({ attribute, value }, index) => (
            <View key={index} style={{ paddingTop: tokens.space.sm, borderTopWidth: tokens.stroke.thin, borderColor: tokens.color.divider }}>
              <Text style={typeStyle(tokens, 'caption')}>{attribute.replace(/_/g, ' ')}</Text>
              <Text style={typeStyle(tokens, 'body')}>{value}</Text>
            </View>
          ))}
        </View> : null}
      </> : <>
        <Text style={typeStyle(tokens, 'bodyMuted')}>{!signedIn && !authLoading ? 'Sign in to see your saved find.' : status === 'missing' ? 'This find is no longer in My Stash.' : status === 'error' ? 'Couldn’t load this saved find.' : 'Loading your saved find…'}</Text>
        {status === 'error' ? <ActionButton label="Try again" onPress={() => setAttempt(value => value + 1)} /> : null}
      </>}
    </ScrollView>
  </View>;
}
