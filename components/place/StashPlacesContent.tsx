import { ICON } from '@/src/theme/controls';
import { EmptyState } from '@/components/status/EmptyState';
import { FailureState } from '@/components/status/FailureState';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { BackHandler, Pressable, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';

import { StashScrollList } from '@/components/commerce/StashScrollFrame';
import { StashFilterBar } from '@/components/commerce/StashFilterBar';
import { activeStashFilter, filterRecentStash, stashFilterOptions, STASH_FILTER_COPY } from '@/src/ui/stashFilters';
import { normalizedPlaceCategory } from '@/src/ui/placeCategories';
import { StashCategoryCard } from '@/components/commerce/StashCategoryCard';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import type { PlaceSourceVideo, PlaceStashItem } from '@/src/types/placeStash';
import { buildPlacesHome, placesColumnCount, STASH_PLACES_COPY, placeStashItemKey, type PlaceCategoryShelf } from '@/src/ui/stashPlaces';
import { FEED_MIN_HIT_TARGET } from '@/src/ui/feedA11y';
import { PlaceCard } from './PlaceCard';
import { PlaceCardSkeleton } from './PlaceCardSkeleton';
import { PlaceSourceVideoModal } from './PlaceSourceVideoModal';

type Props = {
  searching?:boolean;
  findMore?: React.ReactNode;
  page?:{filter:string|null;setFilter:(value:string|null)=>void;categories:{key:string;title:string;count:number}[];total:number;more:()=>void};
  sourceImageFor?: (item: PlaceStashItem) => string | undefined;
  onOpenImage?: (id: string) => void;
  renderPublication?: (item:PlaceStashItem)=>React.ReactNode;
  items: PlaceStashItem[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  error?: unknown;
  refreshing: boolean;
  bottomInset: number;
  onRefresh: () => void;
  onRetry: () => void;
  onSearch: (url: string) => void;
  onRemove?: (item: PlaceStashItem) => void;
};
type ShelfRow = { kind: 'categories'; key: string; items: PlaceCategoryShelf[] }
  | { kind: 'places'; key: string; items: PlaceStashItem[] }
  | { kind: 'heading'; key: string; title: string }
  | { kind: 'filters'; key: string };

/** One virtualized shelf surface for resolved and unverified entries on Android/iOS. */
export function StashPlacesContent({ searching=false,page,findMore,sourceImageFor, onOpenImage, renderPublication, items, status, error, refreshing, bottomInset, onRefresh, onRetry, onSearch, onRemove }: Props) {
  const { tokens } = useThemeMode();
  const dimensions = useWindowDimensions();
  const [contentWidth, setContentWidth] = useState(dimensions.width);
  const columns = placesColumnCount(Math.min(contentWidth, dimensions.width), dimensions.fontScale);
  const home = useMemo(() => buildPlacesHome(items,searching), [items,searching]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const category = home.categories.find(shelf => shelf.key === selectedCategory);
  useEffect(() => {
    if (status === 'ready' && selectedCategory && !category) setSelectedCategory(null);
  }, [category, selectedCategory, status]);
  useFocusEffect(useCallback(() => {
    if (!category) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { setSelectedCategory(null); return true; });
    return () => back.remove();
  }, [category]));
  const [recentFilter, setRecentFilter] = useState<string | null>(null);
  const filters = useMemo(() => stashFilterOptions(page?.categories??home.categories), [page?.categories,home.categories]);
  const activeFilter = activeStashFilter(filters, page?page.filter:recentFilter);
  const recentItems = useMemo(() => page?home.items:filterRecentStash(home.items, activeFilter,
    item => normalizedPlaceCategory(item.category).key), [activeFilter, home.items,page]);
  const [selectedSources, setSelectedSources] = useState<PlaceSourceVideo[] | null>(null);
  const selectedSource = selectedSources?.[0];
  const openSource = (source: PlaceSourceVideo, sources?: PlaceSourceVideo[]) => setSelectedSources(sources?.length ? sources : [source]);
  const initialLoading = home.count === 0 && (status === 'loading' || status === 'idle');
  const failed = status === 'error';
  const count = category?.count ?? (page?(page.filter?page.categories.find(c=>c.key===page.filter)?.count??0:page.total):home.count);
  const countLabel = count === 1 ? '1 place' : `${count} places`;
  const rows = useMemo(() => {
    const result: ShelfRow[] = [];
    if (category) {
      for (let i = 0; i < category.items.length; i += columns) {
        const items = category.items.slice(i, i + columns);
        result.push({ kind: 'places', key: `category:${items.map(placeStashItemKey).join('|')}`, items });
      }
    } else {
      if (home.count || (!searching && page?.total)) {
        result.push({ kind: 'heading', key: 'recent', title: searching?'Search results':STASH_FILTER_COPY.recentlyStashed });
        if (!page) result.push({ kind: 'filters', key: 'recent-filters' });
      }
      for (let i = 0; i < recentItems.length; i += columns) {
        const items = recentItems.slice(i, i + columns);
        result.push({ kind: 'places', key: `recent:${items.map(placeStashItemKey).join('|')}`, items });
      }
    }
    return result;
  }, [category, columns, home, recentItems,page,searching]);

  const notice = (cached: boolean) => <FailureState error={error} variant={cached?'inline':'page'} title={cached?STASH_PLACES_COPY.refreshError:STASH_PLACES_COPY.loadError} message={cached?STASH_PLACES_COPY.refreshErrorHint:STASH_PLACES_COPY.loadErrorHint} onRetry={onRetry} pending={refreshing} />;

  const header = category ? <View style={{ paddingBottom: tokens.space.sm, gap: tokens.space.xs }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Back to all places"
      onPress={() => setSelectedCategory(null)} style={{ minHeight: FEED_MIN_HIT_TARGET, flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs }}>
      <Ionicons name="chevron-back-outline" size={ICON.navigation} color={tokens.color.primary} />
      <Text style={typeStyle(tokens, 'link')}>All places</Text>
    </Pressable>
    <View style={styles.titleRow}>
      <Text accessibilityRole="header" style={typeStyle(tokens, 'sectionTitle')}>{category.title}</Text>
      {!searching && <Text style={typeStyle(tokens, 'tileMeta')}>{countLabel}</Text>}
    </View>
    {failed && home.count > 0 ? notice(true) : null}
  </View> : failed && home.count > 0 ? notice(true) : null;
  const empty = initialLoading ? <View accessible accessibilityLabel="Loading places" accessibilityRole="progressbar"
    accessibilityState={{ busy: true }} style={{ flexDirection: 'row', gap: tokens.space.gridGap }}>
    {Array.from({ length: columns }, (_, index) => <View key={index} style={styles.cell}><PlaceCardSkeleton /></View>)}
  </View> : failed ? notice(false) : <EmptyState icon="location-outline" title={searching?'No matching places':STASH_PLACES_COPY.empty} body={searching?'Try another name or locality.':STASH_PLACES_COPY.emptyHint} />;

  return <>
    <StashScrollList
      key={category?.key ?? 'home'}
      style={styles.list}
      onLayout={event => setContentWidth(event.nativeEvent.layout.width)}
      data={rows} onEndReached={page?.more} onEndReachedThreshold={0.4}
      keyExtractor={row => row.key}
      renderItem={({ item: row }) => row.kind === 'heading'
        ? <View style={[styles.titleRow, { marginTop: tokens.space.xs, gap: tokens.space.gridGap }]}>
          <Text accessibilityRole="header" style={[typeStyle(tokens, 'sectionTitle'), { flexShrink: 1 }]}>{row.title}</Text>
          {!searching && <Text style={[typeStyle(tokens, 'tileMeta'), { flexShrink: 0 }]}>{countLabel}</Text>}
          {findMore}
        </View>
        : row.kind === 'filters'
          ? <StashFilterBar options={filters} selected={activeFilter} onSelect={page?.setFilter??setRecentFilter} accessibilityLabel={STASH_FILTER_COPY.places} />
        : <View style={{ flexDirection: 'row', alignItems: row.kind === 'categories' ? 'flex-start' : 'stretch', gap: tokens.space.gridGap }}>
          {row.kind === 'categories' ? row.items.map(shelf => <StashCategoryCard key={shelf.key} category={shelf}
            placeholder="place" metaLabel={shelf.count === 1 ? '1 place' : `${shelf.count} places`}
            onPress={next => setSelectedCategory(next.key)} />)
            : row.items.map(item => <View key={placeStashItemKey(item)} style={styles.cell}>
              <PlaceCard item={item} sourceImageId={sourceImageFor?.(item)} onOpenImage={onOpenImage} mediaOverlay={renderPublication?.(item)} onSearch={onSearch} onOpenSource={openSource}
                onRemove={onRemove && (item.saveId || item.groupedSaveIds?.length) ? () => onRemove(item) : undefined} />
            </View>)}
          {row.items.length < columns ? <View style={styles.cell} /> : null}
        </View>}
      ItemSeparatorComponent={({leadingItem}: {leadingItem?: ShelfRow}) => (
        <View style={{height: leadingItem?.kind === 'heading' && findMore
          ? tokens.space.actionHeadingGap : tokens.space.gridGap}} />
      )}
      ListHeaderComponent={<>{header}{!rows.length && findMore}</>}
      ListEmptyComponent={empty}
      contentContainerStyle={[styles.content, { paddingHorizontal: tokens.space.screenGutter, paddingBottom: bottomInset + tokens.space.lg }]}
      showsVerticalScrollIndicator={false} alwaysBounceVertical overScrollMode="always"
      initialNumToRender={8} maxToRenderPerBatch={4} windowSize={5}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={tokens.color.primary} colors={[tokens.color.primary]} />}
    />
    {selectedSource ? <PlaceSourceVideoModal key={selectedSource.url} source={selectedSource} sources={selectedSources ?? undefined} onClose={() => setSelectedSources(null)} /> : null}
  </>;
}
const styles = StyleSheet.create({
  list: { flex: 1 }, cell: { flex: 1, minWidth: 0 },
  content: { flexGrow: 1, width: '100%', maxWidth: 680, alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  notice: { borderWidth: StyleSheet.hairlineWidth },
});
