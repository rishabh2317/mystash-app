import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { PUBLIC_STASH_NOTICE } from '@/src/public-stash/privacy';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter, type Href } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { typeStyle } from '@/src/theme/typography';
import { METRICS, myStashChrome, outlineCardChrome } from '@/src/theme/tokens';
import { productPagePath } from '@/src/ui/productPage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/ui/Text';
import {fetchCart} from '@/src/services/cartApi';
import {bagItemFromLine} from '@/src/ui/bag';
import { publicStashRequest } from '@/src/services/publicStashApi';
import { sharePublicStash } from '@/src/public-stash/share';
import type { PublicStashOwner } from '@/src/public-stash/usePublicStashOwner';
import { reconcilePublicationDraft, type PublicationDraft } from '@/src/public-stash/publicationDraft';
import type { BagItemView } from '@/src/ui/bag';
import { ManagementButton, ManagementHeader, ManagementSwitch, useManagementTheme } from './ManagementChrome';
import { PublishedItemsManager } from './PublishedItemsManager';

type Insights = { enabled: boolean; metrics: { views?: number; saves?: number } };
const artwork = [
  require('../../public/home/media/style-small.jpg'),
  require('../../public/home/media/camera-small.jpg'),
  require('../../public/home/media/chair-small.jpg'),
];

export function PublicStashControls({ owner, products }: { owner: PublicStashOwner; products: BagItemView[] }) {
  if (!owner.enabled || !owner.ownerId) return null;
  return <ManagementFlow key={owner.ownerId} owner={owner} products={products} />;
}

function ManagementFlow({ owner, products }: { owner: PublicStashOwner; products: BagItemView[] }) {
  const { colors, tokens } = useManagementTheme();
  const { ink: pillInk, edge, base, button } = myStashChrome(tokens);
  const router = useRouter();
  const focused = useIsFocused();
  const viewport = useWindowDimensions();
  const { fontScale } = viewport;
  const layout = responsiveLayout(viewport);
  const stack = layout.compact || fontScale > 1.25;
  const [screen, setScreen] = useState<'closed' | 'status' | 'items'>('closed');
  const open = screen !== 'closed';
  const [draft, setDraft] = useState<PublicationDraft>({});
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [insightsError, setInsightsError] = useState(false);
  const [analyticsAttempt, setAnalyticsAttempt] = useState(0);
  const { settings, ownerId } = owner;
  const refresh=owner.refreshAll??owner.refresh;
  const [managementProducts,setManagementProducts]=useState<BagItemView[]|null>(null);
  useEffect(()=>{
    if(screen!=='items'||!ownerId) return;
    let current=true;
    void fetchCart(ownerId).then(page=>{if(current)setManagementProducts(page.items.map(bagItemFromLine));})
      .catch(()=>{if(current)setError('Could not load saved product details.');});
    return ()=>{current=false;};
  },[screen,ownerId]);
  const live = settings?.visibility === 'public';

  useEffect(() => {
    if (!open || !ownerId) return;
    let active = true;
    void publicStashRequest<Insights>('/public-stashes/me/insights?days=30', {}, ownerId).then(result => {
      if (active) { setInsights(result); setInsightsError(false); }
    }).catch(() => {
      if (active) setInsightsError(true);
    });
    return () => { active = false; };
  }, [open, ownerId, analyticsAttempt]);

  function back() {
    if (pending.current) return;
    if (screen !== 'items') { setScreen('closed'); return; }
    const leave = () => { setDraft({}); setError(null); setScreen('status'); };
    if (!Object.keys(draft).length) { leave(); return; }
    Alert.alert('Discard unsaved changes?', 'Your saved publication selections will stay as they are.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard changes', style: 'destructive', onPress: leave },
    ]);
  }

  async function save() {
    if (pending.current || !Object.keys(draft).length) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    const remaining = { ...draft };
    try {
      for (const { tab, membership, published } of Object.values(draft)) {
        await owner.mutate(`/public-stashes/me/${tab}/${membership.membershipId}/publication`, {
          published, expectedVersion: membership.version, enablePublic: false,
        });
        delete remaining[membership.membershipId];
        setDraft({ ...remaining });
      }
      setScreen('status');
    } catch {
      const current = await refresh();
      const retry = current ? reconcilePublicationDraft(remaining, current) : remaining;
      setDraft(retry);
      setError(Object.keys(retry).length
        ? 'Some changes could not be saved. Review your selections and try again.'
        : 'The selections have changed. Review the current list.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  function changeVisibility() {
    if (!settings || pending.current) return;
    const visibility = live ? 'private' : 'public';
    Alert.alert(live ? 'Make Public Stash private?' : 'Enable Public Stash?',
      live ? 'Your link will stop working. Your published selections will be kept.'
        : PUBLIC_STASH_NOTICE, [
        { text: 'Cancel', style: 'cancel' },
        { text: live ? 'Make it Private' : 'Go Live', onPress: () => {
          if (pending.current) return;
          pending.current = true;
          setSaving(true);
          setError(null);
          void owner.mutate('/public-stashes/me/visibility', { visibility, expectedVersion: settings.version })
            .catch(() => setError('Could not change visibility. Please try again.'))
            .finally(() => { pending.current = false; setSaving(false); });
        } },
      ]);
  }

  const headline = { ...typeStyle(tokens, 'sectionTitle'), color: colors.ink };
  const visibility = owner.error ? 'unavailable' : settings?.visibility ?? 'loading';
  const strong = { ...typeStyle(tokens, 'tileTitle'), color: colors.ink };
  const muted = { ...typeStyle(tokens, 'caption'), color: colors.muted };
  const panel = { borderRadius: tokens.radius.xxl };
  const card = { ...outlineCardChrome(tokens), borderRadius: tokens.radius.lg, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border };
  const count = (key: 'products' | 'places') => settings?.[key].filter(item => item.published).length ?? 0;
  const selection = `${count('products')} ${count('products') === 1 ? 'Product' : 'Products'} · ${count('places')} ${count('places') === 1 ? 'Place' : 'Places'}`;
  const metric = (key: 'views' | 'saves') => insights?.enabled && !insightsError
    ? (insights.metrics[key] ?? 0).toLocaleString() : '—';

  function openPreview(publicId:string) {
    setScreen('closed');
    router.push({pathname:'/stash/[publicId]',params:{publicId,preview:'1'}});
  }

  function performance() {
    return <View style={{ gap: tokens.space.xs, width: '100%' }}>
      <View style={[styles.metrics, {
        backgroundColor: colors.card, borderColor: colors.border, borderRadius: tokens.radius.md,
      }, fontScale > 1.35 && styles.stacked]}>
        {(['views', 'saves'] as const).map(key => {
          const label = key === 'views' ? 'Views' : 'Saves';
          const value = metric(key);
          return <View key={key} accessible accessibilityLabel={`${label} from Public Stash: ${value}`}
            style={[styles.metric, { padding: tokens.space.sm, gap: tokens.space.xxs },
              key === 'saves' && {
                borderColor: colors.border,
                ...(fontScale > 1.35 ? { borderTopWidth: StyleSheet.hairlineWidth } : { borderLeftWidth: StyleSheet.hairlineWidth }),
              }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.xxs }}>
              <Ionicons accessible={false} name={key === 'views' ? 'eye-outline' : 'bookmark-outline'} size={ICON.compact} color={colors.muted} />
              <Text style={[typeStyle(tokens, 'tileMeta'), { color: colors.muted }]}>{label}</Text>
            </View>
            <Text style={[headline, { fontVariant: ['tabular-nums'] }]}>{value}</Text>
          </View>;
        })}
      </View>
      <Text style={[typeStyle(tokens, 'tileMeta'), styles.center, { color: colors.muted }]}>Last 30 days · {insightsError ? 'Couldn’t load metrics' : !insights ? 'Loading metrics…' : !insights.enabled ? 'Measurement unavailable' : 'Measured activity'}</Text>
      {insightsError ? <ManagementButton outline label="Retry metrics" onPress={() => setAnalyticsAttempt(value => value + 1)} /> : null}
    </View>;
  }

  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={`Public Stash settings, ${visibility}`}
      onPress={() => { setError(null); setScreen('status'); void refresh(); }}
      hitSlop={{top:6,bottom:6,left:2,right:2}}
      style={({pressed}) => [styles.pill, {
        maxWidth: layout.stack ? '100%' : '49%', minHeight: 36, gap: layout.compact ? tokens.space.xxs : tokens.space.xs,
        paddingHorizontal: layout.compact ? tokens.space.xs : tokens.space.sm, borderRadius: tokens.radius.pill,
        borderColor: edge, backgroundColor: button, opacity: pressed ? 0.84 : 1,
      }]}>
      <View accessible={false}>
        <Ionicons accessible={false} name={visibility === 'private' ? 'lock-closed-outline' : 'globe-outline'}
          size={ICON.inline} color={pillInk} />
        {visibility === 'public' && <View style={{
          position: 'absolute', top: -2, right: -3, width: 10, height: 10,
          borderRadius: tokens.radius.pill, borderWidth: 1.5, borderColor: base,
          backgroundColor: tokens.color.success,
        }} />}
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[strong, {
        flexShrink: 1, fontSize: tokens.fontSize.caption, fontFamily: tokens.fontFamily.bold, color: pillInk,
      }]}>Public Stash</Text>
      <Ionicons accessible={false} name="chevron-forward" size={ICON.chevron} color={pillInk} />
    </Pressable>
    {open ? <Modal visible={focused} onRequestClose={back} presentationStyle="fullScreen">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}>
        <ManagementHeader title={screen === 'items' ? 'Manage Published Items' : 'Public Stash'} onBack={back} disabled={saving}
          onHelp={screen === 'items' ? () => Alert.alert('Publication selections', 'Select the Products and Places to show when your Public Stash is live. New saves start private.') : undefined} />
        {screen === 'items' && settings ? <PublishedItemsManager settings={settings} products={managementProducts??products}
          draft={draft} setDraft={setDraft} saving={saving} error={error} onSave={() => void save()}
          onOpenProduct={(productId, product) => router.push(productPagePath(productId, {
            contentSourceId: product?.contentSourceId, userImportId: product?.userImportId, fromPublishedItems: true,
          }) as Href)} /> :
          <ScrollView contentContainerStyle={[styles.page, { paddingHorizontal: tokens.space.md, paddingTop: tokens.space.xs, paddingBottom: tokens.space.lg, gap: tokens.space.sm }]}>
            {!settings ? owner.error ? <ManagementButton label="Retry loading Public Stash" outline onPress={() => void refresh()} /> :
              <ActivityIndicator accessibilityLabel="Loading Public Stash" color={colors.sageText} /> : <>
              <View style={[styles.hero, panel, { backgroundColor: live ? colors.cream : colors.locked, padding: tokens.space.md, gap: tokens.space.sm }]}>
                <HeroArtwork live={live} />
                {live ? <View style={[styles.badge, { backgroundColor: colors.sageTint, borderRadius: tokens.radius.pill }]}>
                  <Ionicons accessible={false} name="globe-outline" size={ICON.card} color={colors.sageText} />
                  <Text style={[strong, { color: colors.sageText, flexShrink: 1 }]}>Your Public Stash is Live</Text>
                </View> : <Text accessibilityRole="header" style={[headline, styles.center]}>Your Public Stash is Off</Text>}
                <Text style={[muted, styles.center]}>{live ? PUBLIC_STASH_NOTICE : 'Your saved Products and Places are private and not visible to others.'}</Text>
                {live ? <>
                  {performance()}
                  <View style={[styles.actions, stack && styles.stacked]}>
                    <View style={stack ? undefined : { flex: 1 }}><ManagementButton label="Preview" icon="play-outline" outline disabled={saving}
                      onPress={() => openPreview(settings.publicId)} /></View>
                    <View style={stack ? undefined : { flex: 1 }}><ManagementButton label="Share Link" icon="share-outline" disabled={saving}
                      onPress={() => { void sharePublicStash(settings.publicId); }} /></View>
                  </View>
                </> : <View style={{ width: '100%', marginTop: METRICS.space.controlInset, gap: METRICS.space.md }}><ManagementButton label={saving ? 'Enabling…' : 'Go Live'} icon="globe-outline"
                  onPress={changeVisibility} busy={saving} /><ManagementButton label="Preview" icon="play-outline" outline disabled={saving} onPress={() => openPreview(settings.publicId)} /></View>}
              </View>
              {error ? <Text accessibilityRole="alert" style={{ color: tokens.color.danger }}>{error}</Text> : null}
              <Pressable accessibilityRole="button" disabled={saving} onPress={() => { setError(null); setScreen('items'); }} style={[card, styles.row, { padding: tokens.space.sm, gap: tokens.space.sm }]}>
                <Ionicons accessible={false} name="layers-outline" size={ICON.card} color={colors.ink} />
                <View style={styles.rowText}>
                  <Text style={strong}>Manage Published Items</Text>
                  <Text style={muted}>{selection} {live ? 'published' : 'selected'}</Text>
                </View>
                <Ionicons accessible={false} name="chevron-forward" size={ICON.chevron} color={colors.muted} />
              </Pressable>
              {live ? <View style={[card, styles.row, { padding: tokens.space.sm, gap: tokens.space.sm }]}>
                <Ionicons accessible={false} name="lock-closed-outline" size={ICON.card} color={colors.ink} />
                <View style={styles.rowText}>
                  <Text style={strong}>Make it Private</Text>
                  <Text style={muted}>Hide your Public Stash and keep your saves private</Text>
                </View>
                <ManagementSwitch label="Make it Private" value={false} disabled={saving} onChange={changeVisibility} />
              </View> : <View style={[panel, styles.history, { backgroundColor: colors.locked }]}>
                <View style={{ flexDirection: 'row', gap: METRICS.space.controlInset, alignItems: 'center' }}>
                  <Ionicons accessible={false} name="stats-chart-outline" size={ICON.card} color={colors.muted} />
                  <Text style={[strong, { flexShrink: 1 }]}>Previous Public Performance</Text>
                </View>
                {performance()}
              </View>}
            </>}
          </ScrollView>}
      </SafeAreaView>
    </Modal> : null}
  </>;
}

function HeroArtwork({ live }: { live: boolean }) {
  const { colors, tokens } = useManagementTheme();
  const { width } = useWindowDimensions();
  const size = Math.min(84, width * 0.22);
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.artwork, { height: size * 1.43 }]}>
    {[-1, 1, 0].map(position => {
      const tile = {
        width: size, height: position ? size : size * 1.15, borderRadius: tokens.radius.xxl,
        position: 'absolute' as const, zIndex: position ? 0 : 1,
        transform: [{ translateX: size * position * 0.76 }, { translateY: position ? size * 0.12 : 0 }, { rotate: `${position * 12}deg` }],
      };
      return live ? <Image key={position} source={artwork[position + 1]} contentFit="cover"
        style={[tile, { borderWidth: 3, borderColor: colors.card, backgroundColor: colors.inset }]} /> :
        <View key={position} style={[tile, styles.lockTile, { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: position ? colors.inset : colors.card }]}>
          {!position ? <Ionicons name="lock-closed" size={size * 0.48} color={colors.muted} /> : null}
        </View>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  page: { maxWidth: 600, width: '100%', alignSelf: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  hero: { alignItems: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, paddingVertical: METRICS.space.xs, gap: METRICS.space.xs },
  center: { textAlign: 'center', alignSelf: 'stretch' },
  actions: { flexDirection: 'row', gap: METRICS.space.md, width: '100%' },
  stacked: { flexDirection: 'column' },
  metrics: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth },
  metric: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  rowText: { flex: 1, gap: METRICS.space.xxs },
  history: { padding: METRICS.space.mediaGutter, gap: METRICS.space.controlInset },
  artwork: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', width: '100%' },
  lockTile: { alignItems: 'center', justifyContent: 'center' },
});
