import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { EmptyState } from '@/components/status/EmptyState';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Text } from '@/components/ui/Text';
import { typeStyle } from '@/src/theme/typography';
import { METRICS, outlineCardChrome } from '@/src/theme/tokens';
import { PlaceImage } from '@/components/place/PlaceImage';
import { fetchAllPlaces } from '@/src/services/placesApi';
import type { Publication, StashSettings } from '@/src/services/publicStashApi';
import type { PlaceStashItem } from '@/src/types/placeStash';
import type { BagItemView } from '@/src/ui/bag';
import { placeCardView } from '@/src/ui/stashPlaces';
import { editPublication, type PublicationDraft, type PublicationTab } from '@/src/public-stash/publicationDraft';
import { ManagementButton, ManagementSwitch, useManagementTheme } from './ManagementChrome';

export function PublishedItemsManager({ settings, products, draft, setDraft, saving, error, onSave, onOpenProduct }: {
  settings: StashSettings; products: BagItemView[]; draft: PublicationDraft;
  setDraft: React.Dispatch<React.SetStateAction<PublicationDraft>>;
  saving: boolean; error: string | null; onSave: () => void;
  onOpenProduct: (id: string, product?: BagItemView) => void;
}) {
  const { colors, tokens } = useManagementTheme();
  const viewport = useWindowDimensions();
  const { fontScale } = viewport;
  const compact = responsiveLayout(viewport).compact || fontScale > 1.25;
  const [tab, setTab] = useState<PublicationTab>('products');
  const [placeResult, setPlaceResult] = useState<{ items: PlaceStashItem[]; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const loadPlaces = tab === 'places' && placeResult === null;
  useEffect(() => {
    if (!loadPlaces) return;
    let active = true;
    void fetchAllPlaces(() => active).then(page => {
      if (active) setPlaceResult({ items: page.items, failed: false });
    }).catch(() => {
      if (active) setPlaceResult({ items: [], failed: true });
    });
    return () => { active = false; };
  }, [loadPlaces, attempt]);
  const productIndex = useMemo(() => new Map(products.map(item => [item.cartItemId, item])), [products]);
  const placeIndex = useMemo(() => {
    const index = new Map<string, PlaceStashItem>();
    for (const item of placeResult?.items ?? []) {
      for (const id of [item.saveId, ...item.groupedSaveIds ?? []]) if (id) index.set(id, item);
    }
    return index;
  }, [placeResult]);

  const checked = (item: Publication) => draft[item.membershipId]?.published ?? item.published;
  const count = (key: PublicationTab) => settings[key].filter(checked).length;
  const visible = settings[tab];
  const eligible = visible.filter(row => row.itemId);
  const all = eligible.length > 0 && eligible.every(checked);
  const selected = count('products') + count('places');
  const noun = tab === 'products' ? 'Products' : 'Places';
  const card = { ...outlineCardChrome(tokens), backgroundColor: colors.card, borderColor: colors.border, borderRadius: tokens.radius.lg, borderWidth: StyleSheet.hairlineWidth };
  const muted = { ...typeStyle(tokens, 'tileMeta'), color: colors.muted };
  const strong = { ...typeStyle(tokens, 'tileTitle'), color: colors.ink };

  function selectAll() {
    setDraft(previous => eligible.reduce((next, row) => editPublication(next, tab, row, !all), previous));
  }

  return <>
    <FlatList data={visible} keyExtractor={item => item.membershipId}
      contentContainerStyle={{ paddingHorizontal: tokens.space.md, paddingTop: tokens.space.xs, paddingBottom: tokens.space.md }} keyboardShouldPersistTaps="handled"
      ListHeaderComponent={<View style={{ gap: tokens.space.sm, paddingBottom: tokens.space.xxs }}>
        <Text style={[typeStyle(tokens, 'caption'), { color: colors.muted }]}>Choose what appears on your Public Stash.</Text>
        <View style={[styles.tabs, card, { borderRadius: tokens.radius.pill, flexDirection: compact ? 'column' : 'row' }]}>
          {(['products', 'places'] as const).map(key => <Pressable key={key} accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }} onPress={() => setTab(key)}
            style={[styles.tab, { borderRadius: tokens.radius.pill, backgroundColor: tab === key ? colors.inset : 'transparent' }]}>
            <Ionicons accessible={false} name={key === 'products' ? 'cube-outline' : 'location-outline'} size={ICON.compact} color={tab === key ? colors.ink : colors.muted} />
            <Text style={[strong, { textAlign: 'center', flexShrink: 1 }]}>{key === 'products' ? 'Products' : 'Places'} ({count(key)})</Text>
          </Pressable>)}
        </View>
        <View style={[styles.count, compact && { flexDirection: 'column', alignItems: 'flex-start', gap: 0 }]}>
          <Text style={[muted, { color: colors.ink, flexShrink: 1 }]}>{count(tab)} of {visible.length} {noun} {Object.keys(draft).length || settings.visibility === 'private' ? 'selected' : 'published'}</Text>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: all, disabled: saving || !eligible.length }}
            disabled={saving || !eligible.length} onPress={selectAll} style={styles.select}>
            <Text style={[strong, { color: saving || !eligible.length ? colors.muted : colors.sageText }]}>{all ? 'Deselect All' : 'Select All'}</Text>
            <Ionicons accessible={false} name={all ? 'checkbox' : 'square-outline'} size={ICON.inline} color={all ? colors.sageText : colors.ink} />
          </Pressable>
        </View>
        {loadPlaces ? <ActivityIndicator accessibilityLabel="Loading saved Places" color={colors.sageText} /> : null}
        {tab === 'places' && placeResult?.failed ? <ManagementButton label="Retry loading Place details" outline onPress={() => { setPlaceResult(null); setAttempt(value => value + 1); }} /> : null}
      </View>}
      ListEmptyComponent={<EmptyState title={`No saved ${noun.toLowerCase()} yet`} />}
      renderItem={({ item }) => {
        const product = tab === 'products' ? productIndex.get(item.membershipId) : undefined;
        const place = tab === 'places' ? placeIndex.get(item.membershipId) : undefined;
        const title = product?.title ?? place?.name ?? (tab === 'products' ? 'Saved product' : 'Saved place');
        const detail = !item.itemId ? 'Identify this item before publishing' :
          product ? product.priceLabel ?? product.brand : place ? placeCardView(place).location ?? place.category : null;
        const thumb = { width: 48, height: 48, borderRadius: tokens.radius.sm };
        const thumbnail = tab === 'places' && item.itemId ? <PlaceImage placeId={item.itemId} name={title} width={128} style={thumb}>
          {({ image, attribution }) => <View style={{ width: thumb.width }}>{image}{attribution}</View>}
        </PlaceImage> : product?.imageUrl ? <Image source={product.imageUrl} style={[thumb, { backgroundColor: colors.cream }]} contentFit="cover" /> :
          <View style={[thumb, styles.placeholder, { backgroundColor: colors.cream }]}><Ionicons name={tab === 'products' ? 'cube-outline' : 'location-outline'} size={ICON.card} color={colors.muted} /></View>;
        const rowContent = <>
          {thumbnail}
          <View style={{ flex: 1, minWidth: 0, gap: tokens.space.xxs / 2 }}>
            <Text numberOfLines={1} style={[typeStyle(tokens, 'cardTitle'), {color:colors.ink}]}>{title}</Text>
            {detail ? <Text numberOfLines={1} style={muted}>{detail}</Text> : null}
          </View>
        </>;
        const productId = tab === 'products' ? product?.productId ?? item.itemId : null;
        const contentStyle = [styles.rowContent, { gap: tokens.space.xs, padding: tokens.space.xxs }];
        return <View style={[styles.row, card, { paddingHorizontal: tokens.space.xxs }]}>
          {productId ? <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title}`}
            disabled={saving} onPress={() => onOpenProduct(productId, product)}
            style={({ pressed }) => [...contentStyle, { opacity: pressed ? tokens.motion.pressOpacity : 1 }]}>
            {rowContent}
          </Pressable> : <View style={contentStyle}>{rowContent}</View>}
          <ManagementSwitch label={`Publish ${title}`} value={checked(item)} disabled={saving || !item.itemId}
            onChange={value => setDraft(previous => editPublication(previous, tab, item, value))} />
        </View>;
      }}
      ItemSeparatorComponent={() => <View style={{ height: tokens.space.xs }} />}
    />
    <View style={[styles.footer, card, { marginHorizontal: tokens.space.sm, padding: tokens.space.sm, gap: tokens.space.xs }]}>
      {error ? <Text accessibilityRole="alert" style={{ color: tokens.color.danger }}>{error}</Text> : null}
      <View style={[styles.summary, compact && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={{ flex: compact ? undefined : 1, gap: METRICS.space.badgeInset }}>
          <Text style={[typeStyle(tokens, 'sectionTitle'), { color: colors.ink }]}>{selected} selected</Text>
          <Text style={muted}>{settings.visibility === 'private' ? 'Visible when you go live' : 'Visible on your Public Stash'}</Text>
        </View>
        <ManagementButton label={saving ? 'Saving…' : 'Save Changes'} busy={saving}
          disabled={!Object.keys(draft).length} onPress={onSave} />
      </View>
    </View>
  </>;
}

const styles = StyleSheet.create({
  tabs: { padding: METRICS.space.badgeInset, gap: METRICS.space.badgeInset },
  tab: { flex: 1, minHeight: 42, padding: METRICS.space.xs, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: METRICS.space.xs },
  count: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: METRICS.space.sm },
  select: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 7 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 60 },
  rowContent: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center' },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  footer: { marginTop: METRICS.space.xxs, marginBottom: METRICS.space.xs },
  summary: { flexDirection: 'row', alignItems: 'center', gap: METRICS.space.controlInset },
});
