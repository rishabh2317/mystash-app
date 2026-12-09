import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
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
import { ProductIdentity } from '@/components/product/ProductIdentity';
import { FindMerchantLinks } from '@/components/find/FindMerchantLinks';
import { CardActionButton } from '@/components/ui/CardActionButton';
import { FindImage } from '@/components/find/FindImage';
import { savedFindShopping, type SavedShopping } from '@/src/ui/savedFindShopping';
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

  const [shopping, setShopping] = useState<SavedShopping | 'error' | null>(null);
  const [shopAttempt, setShopAttempt] = useState(0);
  useEffect(() => {
    if (!item) return;
    let current = true;
    setShopping(null);
    void savedFindShopping(item, findApi).then(value => {
      if (current) setShopping(value);
    }).catch(() => { if (current) setShopping('error'); });
    return () => { current = false; };
  }, [item, shopAttempt]);

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/stash');
  }

  async function openShopping(resolve: () => Promise<string> | string) {
    setPending('shop');
    try {
      const destination = safeFindUrl(await resolve());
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
    <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 640, alignSelf: 'center', padding: tokens.space.md, paddingBottom: insets.bottom + tokens.space.lg, gap: tokens.space.xl }}>
      {item ? <>
        <ProductIdentity title={item.title} brand={item.brand} renderImage={style => <FindImage url={item.imageUrl} cacheKey={item.id} style={style}
          fallback={<PrivateFindImage id={item.id} similarImage={item.similarImage} savedFinding style={style}/>}/>}>
          <Text style={typeStyle(tokens, 'tileMeta')}>Private · Saved from Find</Text>
          <Text style={typeStyle(tokens, 'bodyMuted')}>{item.exact?'Exact match':'Exact product unconfirmed'}</Text>
        </ProductIdentity>
        {shopping && shopping !== 'error' && shopping.kind === 'listings' ? (
          <FindMerchantLinks title={item.title} listings={shopping.listings} disabled={!!pending} onOpen={listing =>
            void openShopping(async () => (await findApi.resolveListing(shopping.importId, item.id, listing.id, listing.country)).url)} />
        ) : <View style={{ gap: tokens.space.sm }}>
          <Text style={typeStyle(tokens, 'sectionTitle')}>{shopping && shopping !== 'error' && shopping.kind === 'store' ? 'Where to shop' : 'Shopping options'}</Text>
          {shopping === 'error' ? <CardActionButton label="Retry shopping options" icon="refresh-outline" accessibilityLabel="Retry shopping options" onPress={() => setShopAttempt(n => n + 1)} />
            : !shopping ? <Text style={typeStyle(tokens, 'tileMeta')}>Checking shopping options…</Text>
            : <CardActionButton label={shopping.kind === 'store' ? 'View listing · ' + shopping.label : shopping.label}
                sources={[shopping.url]} icon="search-outline" accessibilityLabel={shopping.label + ', ' + item.title}
                disabled={!!pending} onPress={() => void openShopping(async () => {
                  const current=await savedFindShopping(item,findApi);
                  if(current.kind==='listings' || current.url!==shopping.url) {
                    if(active.current)setShopping(current);
                    throw new Error('Shopping destination revised');
                  }
                  return current.url;
                })} />}
        </View>}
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
