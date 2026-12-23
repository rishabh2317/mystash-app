import { ICON } from '@/src/theme/controls';
import { subscribeFeedReload } from '@/src/services/feedRefresh';
import { EmptyState } from '@/components/status/EmptyState';
import { readFailure } from '@/src/ui/apiFailure';
import { FailureState } from '@/components/status/FailureState';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, FlatList, Keyboard, Pressable, ScrollView, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ExploreHeader } from '@/components/search/ExploreHeader';
import { RecentSearches } from '@/components/search/RecentSearches';
import { DiscoverCreatorsSection } from '@/components/profile/DiscoverCreatorsSection';
import { useRecentSearches } from '@/src/hooks/useRecentSearches';
import { useFollowStore } from '@/src/services/creatorFollowOrchestration';
import type { DiscoverCreatorSuggestion } from '@/src/ui/discoverCreators';


import { CollectionTile } from '@/components/collection/CollectionTile';
import { PublicCollectionTile } from '@/components/collection/PublicCollectionTile';
import { ProductCard } from '@/components/commerce/ProductCard';
import { StashCategoryCard } from '@/components/commerce/StashCategoryCard';
import { CreatorCard } from '@/components/creator/CreatorCard';
import { EXPLORE_ASPECT, exploreLayout } from '@/src/ui/exploreLayout';
import { SearchResultsTabs } from '@/components/search/SearchResultsTabs';
import {
  CreatorRailSkeleton,
  SearchDiscoverSkeleton,
  SearchMoreSkeleton,
  SearchResultsSkeleton,
} from '@/components/search/SearchSkeletonLayouts';
import { ContentRail } from '@/components/ui/ContentRail';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import {
  dedupeById,
  mapSearchCollectionCard,
  mapSearchCreatorCard,
  mapSearchProductCardThin,
  patchSearchProductRows,
} from '@/src/mappers/searchMapper';
import { hydrateSearchProducts } from '@/src/mappers/searchProductHydration';
import {
  useProductAddToCartHandler,
  useProductBuyHandler,
} from '@/src/services/productActionOrchestration';
import {
  recordSearchClick,
  searchAutocomplete,
  searchBlended,
  type AutocompleteSuggestion,
  type SearchEntityType,
  type SearchResultCard,
} from '@/src/services/searchApi';
import { fetchVideosForSearch } from '@/src/services/supabase';
import { shouldResetSearchSession } from '@/src/state/searchSession';
import { emptySearchSession, mergeSearchSections, replaceSearchQuery as nextSearchSession,
  searchResponseIsCurrent, type SearchSections, type SearchTabState, type SearchSession } from '@/src/state/searchResultSession';
import { METRICS, outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import type { CollectionViewModel } from '@/src/types/collection';
import type { CreatorViewModel } from '@/src/types/creator';
import { videosToExploreCollections } from '@/src/mappers/exploreCollectionMapper';
import { collectionTilePressPath } from '@/src/ui/collectionLayout';
import { productPagePath } from '@/src/ui/productPage';
import {
  beginSearchReelSession,
  searchReelPath,
  shouldOpenSearchReelFeed,
} from '@/src/ui/searchReelNavigation';
import { loadSearchDiscoverLanding } from '@/src/ui/searchDiscoverLoad';
import type {
  CreatorProductShelf,
  SearchDiscoverLanding,
} from '@/src/ui/searchDiscoverUx';
import {
  buildSearchDiscoverLanding,
  creatorProductShelfHref,
  creatorProductShelfMetaLabel,
  creatorProductShelfToStashCategoryCard,
  SEARCH_DISCOVER_COPY,
  searchDiscoverHasContent,
} from '@/src/ui/searchDiscoverUx';
import { searchConstraintChipLabel } from '@/src/ui/searchSections';
import { resolveListLoadState } from '@/src/ui/contentLoadState';

import { SEARCH_DEBOUNCE_MS as DEBOUNCE_MS } from '@/src/state/searchResultSession';
const PAGE_LIMIT = 20;

const EMPTY_DISCOVER: SearchDiscoverLanding = {
  posts: [],
  productCollections: [],
  products: [],
};

const suggestionIcons = {
  creator: 'person-outline', collection: 'play-circle-outline', product: 'bag-handle-outline',
  trending: 'trending-up-outline', recent: 'time-outline',
} as const;

function cardsToSections(cards: {
  collections: SearchResultCard[];
  creators: SearchResultCard[];
  products: SearchResultCard[];
}): SearchSections {
  const collections = dedupeById(
    cards.collections
      .map(mapSearchCollectionCard)
      .filter((c): c is CollectionViewModel => c != null),
    (c) => c.collectionId,
  );
  const creators = dedupeById(
    cards.creators
      .map(mapSearchCreatorCard)
      .filter((c): c is CreatorViewModel => c != null),
    (c) => c.userId,
  );
  const products = dedupeById(cards.products.map(mapSearchProductCardThin)
    .filter((row): row is CatalogProductViewModel => row !== null), row => row.id);
  return { collections, creators, products };
}

function partitionResults(results: SearchResultCard[]): {
  collections: SearchResultCard[];
  creators: SearchResultCard[];
  products: SearchResultCard[];
} {
  return {
    collections: results.filter((r) => r.entityType === 'collection'),
    creators: results.filter((r) => r.entityType === 'creator'),
    products: results.filter((r) => r.entityType === 'product'),
  };
}

type ListRow =
  | { key: string; kind: 'discover_creators' }
  | { key: string; kind: 'discover_posts' }
  | { key: string; kind: 'discover_product_collections' }
  | { key: string; kind: 'discover_products' }
  | { key: string; kind: 'landing_empty' }
  | { key: string; kind: 'banner'; text: string }
  | { key: string; kind: 'status'; text: string; action?: () => void }
  | { key: string; kind: 'collection_row'; collections: CollectionViewModel[] }
  | { key: string; kind: 'creator'; creator: CreatorViewModel }
  | { key: string; kind: 'product_row'; products: CatalogProductViewModel[] }
  | { key: string; kind: 'skeleton_discover' }
  | { key: string; kind: 'skeleton_search' }
  | { key: string; kind: 'skeleton_more' }
  | { key: string; kind: 'footer' };

export default function ExploreScreen() {
  const { user } = useAuth();
  return <ExploreContent key={user?.id ?? 'guest'} />;
}

function ExploreContent() {
  const router = useRouter();
  const pathname = usePathname();
  const { width: screenWidth, fontScale } = useWindowDimensions();
  const { tokens } = useThemeMode();
  const { user } = useAuth();
  const {items: recent, remember, remove} = useRecentSearches(user?.id);
  const follows = useFollowStore();
  const [pendingCreators, setPendingCreators] = useState(true);
  const [creators, setCreators] = useState<DiscoverCreatorSuggestion[]>([]);
  const [editing, setEditing] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const onBuy = useProductBuyHandler();
  const onAddToCart = useProductAddToCartHandler();
  const [input, setInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<SearchEntityType>('collection');
  const [session, setSession] = useState<SearchSession>(() => emptySearchSession());
  const [storedDiscover, setDiscover] = useState<SearchDiscoverLanding>(EMPTY_DISCOVER);
  const [storedReels,setDiscoverReels] = useState<CollectionViewModel[]>([]);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [creatorError, setCreatorError] = useState<string | null>(null);
  const [discoverLoading, setDiscoverLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const sessionRef = useRef(session), inputRef = useRef(input), queryEpoch = useRef(0);
  const pageSeries = useRef<Record<SearchEntityType, number>>({collection: 0, creator: 0, product: 0});
  const tabRequestRef = useRef<Record<SearchEntityType, number>>({ collection: 0, creator: 0, product: 0 });
  const busyRef = useRef<Record<SearchEntityType, boolean>>({ collection: false, creator: false, product: false });
  const previousOwnerRef = useRef(`${user?.id ?? 'guest'}:0`);
  const measurementRef=useRef<Record<SearchEntityType,{requestId:string|null;results:{id:string;entityType:string}[]}>>({
    collection:{requestId:null,results:[]},creator:{requestId:null,results:[]},product:{requestId:null,results:[]}});
  const prevPathRef = useRef<string | null>(null);
  sessionRef.current = session;
  inputRef.current = input;

  const text = tokens.color.text;



  const GUTTER = tokens.space.screenGutter;
  const GRID_GAP = tokens.space.gridGap;
  const { collection: postCardWidth, product: productCardWidth, columns: resultColumns } =
    exploreLayout(screenWidth, fontScale);
  const categoryCardWidth = (screenWidth - GUTTER * 2 - GRID_GAP) / 2;
  const resultCardWidth = (screenWidth - GUTTER * 2 - GRID_GAP * (resultColumns - 1)) / resultColumns;
  const railGap = tokens.space.railGap;

  const [visibilityRevision, setVisibilityRevision] = useState(0);
  const scope=JSON.stringify([user?.id??null,visibilityRevision]);
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const [loadedScope,setLoadedScope]=useState<string|null>(null);
  const discover=loadedScope===scope?storedDiscover:EMPTY_DISCOVER;
  const discoverReels=loadedScope===scope?storedReels:[];
  const retryCreators = useRef<(() => void) | null>(null);
  const discoveryRequest = useRef<AbortController|null>(null);
  const discoverGeneration = useRef(0);
  useEffect(() => subscribeFeedReload(reason => {
    if (reason === 'visibility') setVisibilityRevision(value => value + 1);
  }), []);

  const loadDiscover = useCallback(async () => {
    const generation = ++discoverGeneration.current;
    discoveryRequest.current?.abort();
    const request = new AbortController();
    discoveryRequest.current=request;
    retryCreators.current = null;
    setDiscoverLoading(true);
    setDiscoverError(null);
    setCreatorError(null);
    setPendingCreators(true);
    try {
      const videos = await fetchVideosForSearch(request.signal);
      if (generation !== discoverGeneration.current || scopeRef.current!==scope) return;
      setLoadedScope(scope);
      setDiscoverReels(videosToExploreCollections(videos));
      // Progressive paint: sync shelves first, then replace with hydrated data.
      setDiscover(buildSearchDiscoverLanding(videos));
      setDiscoverLoading(false);
      const hydrated = await loadSearchDiscoverLanding(videos, {
        owner: user?.id,
        follows, signal:request.signal,
        onRetryReady: retry => {
          retryCreators.current = () => {
            if (generation !== discoverGeneration.current || scopeRef.current !== scope || request.signal.aborted) return;
            setCreatorError(null);
            setPendingCreators(true);
            retry();
          };
        },
        onCreators: (items, error) => {
          if (generation !== discoverGeneration.current || scopeRef.current !== scope) return;
          if (error) {
            const failure = readFailure(error, 'Couldn’t load creator suggestions.');
            setCreatorError(failure.message);
            if (!failure.retain) setCreators([]);
          } else setCreators(items);
          setPendingCreators(false);
        },
      });
      if (generation === discoverGeneration.current && scopeRef.current===scope) setDiscover(hydrated);
    } catch (error) {
      if (generation !== discoverGeneration.current || scopeRef.current !== scope || request.signal.aborted) return;
      const failure = readFailure(error, 'Couldn’t load Explore. Please try again.');
      if (!failure.retain) {
        request.abort();
        setLoadedScope(null);
        setCreators([]);
        setDiscover(EMPTY_DISCOVER);
        setDiscoverReels([]);
      }
      setDiscoverError(failure.message);
      setPendingCreators(false);
      setDiscoverLoading(false);
    }
  }, [scope, follows, user?.id]);

  useEffect(() => {
    setCreators([]);
    setDiscover(EMPTY_DISCOVER);
    setDiscoverReels([]);
    void loadDiscover();
    return () => { discoverGeneration.current++; discoveryRequest.current?.abort(); };
  }, [loadDiscover, visibilityRevision, user?.id]);

  const replaceQuery = useCallback((value: string) => {
    const query = value.trim();
    inputRef.current = value;
    setInput(value);
    if (query !== sessionRef.current.query) {
      queryEpoch.current++;
      busyRef.current = { collection: false, creator: false, product: false };
      const next = nextSearchSession(sessionRef.current, query);
      sessionRef.current = next;
      setSession(next);
      if (!query) setSelectedCategory('collection');
      measurementRef.current = { collection:{requestId:null,results:[]},creator:{requestId:null,results:[]},product:{requestId:null,results:[]} };
    }
    setSuggestions([]);
  }, []);

  const resetTypedSearch = useCallback(() => {
    replaceQuery('');
    setDebouncedQuery('');
    setScrolled(false);
    setRefreshing(false);
    setShowSuggestions(false);
  }, [replaceQuery]);

  useEffect(() => {
    const prev = prevPathRef.current;
    if (shouldResetSearchSession(prev, pathname)) {
      resetTypedSearch();
    }
    prevPathRef.current = pathname;
  }, [pathname, resetTypedSearch]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(input.trim()), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [input]);

  const activeTab = session.tabs[selectedCategory];
  const sections = activeTab.sections;
  const nextCursor = activeTab.nextCursor;
  const searchIntent = activeTab.intent;
  const error = activeTab.error;
  const loading = activeTab.loading;
  const loadingMore = activeTab.loadingMore;
  const zeroResult = activeTab.zeroResult;

  const updateTab = useCallback((query: string, category: SearchEntityType, update: (tab: SearchTabState) => SearchTabState) => {
    const previous = sessionRef.current;
    if (previous.query !== query) return;
    const next = { ...previous, tabs: { ...previous.tabs, [category]: update(previous.tabs[category]) } };
    sessionRef.current = next;
    setSession(next);
  }, []);

  const runSearch = useCallback(async (q: string, category: SearchEntityType, opts?: { append?: boolean; force?: boolean }) => {
    const query = q.trim();
    if (!query || query !== inputRef.current.trim() || sessionRef.current.query !== query) return;
    const current = sessionRef.current.tabs[category];
    const append = Boolean(opts?.append && current.nextCursor);
    if ((opts?.append && !append) || busyRef.current[category]
      || (!append && current.loaded && !opts?.force)) return;
    const cursor = append ? current.nextCursor : null;
    const epoch = queryEpoch.current, request = ++tabRequestRef.current[category];
    if (!append) pageSeries.current[category]++;
    const series = pageSeries.current[category], requestScope = scopeRef.current;
    busyRef.current[category] = true;
    updateTab(query, category, tab => ({ ...tab, loading: !append && !tab.loaded,
      refreshing: !append && tab.loaded, loadingMore: append, error: null, moreError: null }));

    try {
      const res = await searchBlended({
        q: query,
        entityType: category,
        presentation: 'unified',
        measureTypedResults: true,
        limit: PAGE_LIMIT,
        cursor,
      });
      if (!searchResponseIsCurrent(sessionRef.current, inputRef.current, query, epoch, queryEpoch.current, request, tabRequestRef.current[category])) return;
      const cards = partitionResults(res.results);
      const mapped = cardsToSections(cards);
      if (!searchResponseIsCurrent(sessionRef.current, inputRef.current, query, epoch, queryEpoch.current, request, tabRequestRef.current[category])) return;
      if (!append) measurementRef.current[category] = { requestId: res.measurementRequestId ?? null, results: res.results };
      updateTab(query, category, tab => ({ ...tab, sections: append ? mergeSearchSections(tab.sections, mapped) : mapped,
        nextCursor: res.nextCursor, zeroResult: !append && Boolean(res.zeroResult),
        intent: typeof res.intent === 'string' ? res.intent : null, error: null, loaded: true }));
      if (cards.products.length) {
        void hydrateSearchProducts(cards.products).then(products => {
          if (scopeRef.current !== requestScope || queryEpoch.current !== epoch ||
              inputRef.current.trim() !== query || pageSeries.current[category] !== series) return;
          updateTab(query, category, tab => ({ ...tab, sections: { ...tab.sections,
            products: patchSearchProductRows(tab.sections.products, products) } }));
        }).catch(() => { /* The indexed cards remain actionable. */ });
      }
    } catch (e) {
      if (!searchResponseIsCurrent(sessionRef.current, inputRef.current, query, epoch, queryEpoch.current, request, tabRequestRef.current[category])) return;
      const failure = readFailure(e, 'Couldn’t load results. Please try again.');
      updateTab(query, category, tab => ({
        ...(failure.retain ? tab : emptySearchSession(query).tabs[category]),
        loaded: true,
        error: append && failure.retain ? null : failure.message,
        moreError: append && failure.retain ? failure.message : null,
      }));
    } finally {
      if (request === tabRequestRef.current[category]) busyRef.current[category] = false;
      if (epoch === queryEpoch.current && request === tabRequestRef.current[category])
        updateTab(query, category, tab => ({ ...tab, loading: false, loadingMore: false, refreshing: false }));
    }
  }, [updateTab]);

  useEffect(() => {
    if (debouncedQuery && debouncedQuery === inputRef.current.trim()) void runSearch(debouncedQuery, selectedCategory);
  }, [debouncedQuery, selectedCategory, runSearch]);

  useEffect(() => {
    const owner = `${user?.id ?? 'guest'}:${visibilityRevision}`;
    if (previousOwnerRef.current === owner) return;
    previousOwnerRef.current = owner;
    queryEpoch.current++;
    busyRef.current = { collection: false, creator: false, product: false };
    const query = inputRef.current.trim(), next = emptySearchSession(query);
    sessionRef.current = next;
    setSession(next);
    setSelectedCategory('collection');
    setSuggestions([]);
    if (query) void runSearch(query, 'collection');
  }, [user?.id, runSearch, visibilityRevision]);

  useEffect(() => {
    const q = input.trim();
    if (!showSuggestions || !editing || q.length < 2) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      void searchAutocomplete({ q, limit: 8 })
        .then((res) => {
          if (!cancelled) {
            // Only the local, removable history supplies recent searches.
            setSuggestions(res.suggestions.filter(item => item.kind !== 'recent'));
          }
        })
        .catch(() => {
          if (!cancelled) setSuggestions([]);
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [input, user?.id, visibilityRevision, editing, showSuggestions]);

  const emitClick = useCallback(
    (entityType: 'collection' | 'creator' | 'product', id: string) => {
      const q = sessionRef.current.query;
      if (!q) return;
      remember(q);
      const measurement = measurementRef.current[entityType];
      void recordSearchClick({
        query: q,
        clickedId: id,
        clickedEntityType: entityType,
        requestId:measurement.requestId,
        rank:measurement.results.findIndex(r=>r.id===id&&r.entityType===entityType),
      }).catch(() => {
        /* analytics must not block nav */
      });
    },
    [remember],
  );

  const onCollectionPress = useCallback(
    (collection: CollectionViewModel) => {
      Keyboard.dismiss();
      setShowSuggestions(false);
      emitClick('collection', collection.collectionId);

      const openSearchReel = shouldOpenSearchReelFeed({
        hasActiveQuery: Boolean(debouncedQuery.trim()),
        collections: sections.collections,
        tappedCollectionId: collection.collectionId,
      });

      if (openSearchReel) {
        beginSearchReelSession({
          query: debouncedQuery,
          entityType: 'collection',
          collections: sections.collections,
          startCollectionId: collection.collectionId,
          nextCursor,
        });
        router.push(searchReelPath(collection.collectionId) as Href);
        return;
      }

      router.push(collectionTilePressPath(collection.collectionId) as Href);
    },
    [debouncedQuery, emitClick, nextCursor, router, sections.collections],
  );

  const onDiscoverCollectionPress = useCallback(
    (collection: CollectionViewModel) => {
      Keyboard.dismiss();
      router.push(collectionTilePressPath(collection.collectionId, {collections:discoverReels}) as Href);
    },
    [router, discoverReels],
  );

  const onProductCollectionPress = useCallback(
    (shelf: CreatorProductShelf) => {
      Keyboard.dismiss();
      router.push(creatorProductShelfHref(shelf.username) as Href);
    },
    [router],
  );

  const onCreatorPress = useCallback(
    (creator: CreatorViewModel) => {
      Keyboard.dismiss();
      setShowSuggestions(false);
      emitClick('creator', creator.userId);
      router.push(`/creator/${encodeURIComponent(creator.username)}` as Href);
    },
    [emitClick, router],
  );

  const onProductPress = useCallback(
    (product: CatalogProductViewModel) => {
      Keyboard.dismiss();
      setShowSuggestions(false);
      const productId = product.catalogProductId ?? product.id;
      if (product.catalogProductId) {
        emitClick('product', product.catalogProductId);
      }
      router.push(productPagePath(productId) as Href);
    },
    [emitClick, router],
  );

  const onSuggestionPress = useCallback(
    (s: AutocompleteSuggestion) => {
      setShowSuggestions(false);
      Keyboard.dismiss();
      if (s.entityType === 'creator' && s.id && s.text) {
        const handle = s.text.replace(/^@/, '').trim();
        if (handle) {
          emitClick('creator', s.id);
          router.push(`/creator/${encodeURIComponent(handle)}` as Href);
          return;
        }
      }
      if (s.entityType === 'collection' && s.id) {
        emitClick('collection', s.id);
        const openSearchReel = shouldOpenSearchReelFeed({
          hasActiveQuery: Boolean(debouncedQuery.trim()),
          collections: sections.collections,
          tappedCollectionId: s.id,
        });
        if (openSearchReel) {
          beginSearchReelSession({
            query: debouncedQuery,
            entityType: 'collection',
            collections: sections.collections,
            startCollectionId: s.id,
            nextCursor,
          });
          router.push(searchReelPath(s.id) as Href);
          return;
        }
        router.push(collectionTilePressPath(s.id) as Href);
        return;
      }
      if (s.entityType === 'product' && s.id) {
        emitClick('product', s.id);
        router.push(productPagePath(s.id) as Href);
        return;
      }
      remember(s.text);
      replaceQuery(s.text);
      setDebouncedQuery(s.text.trim());
    },
    [debouncedQuery, emitClick, nextCursor, remember, replaceQuery, router, sections.collections],
  );

  const onLoadMore = useCallback(() => {
    if (activeTab.moreError || error || !debouncedQuery || debouncedQuery !== input.trim() || !nextCursor || loading || loadingMore) return;
    void runSearch(debouncedQuery, selectedCategory, { append: true });
  }, [activeTab.moreError, error, debouncedQuery, input, nextCursor, loading, loadingMore, selectedCategory, runSearch]);

  const onRefresh = useCallback(() => {
    if (!input.trim()) {
      setRefreshing(true);
      void loadDiscover().finally(() => setRefreshing(false));
      return;
    }
    if (debouncedQuery === input.trim()) void runSearch(debouncedQuery, selectedCategory, { force: true });
  }, [debouncedQuery, input, loadDiscover, runSearch, selectedCategory]);

  const hasQuery = input.trim().length > 0;
  const queryReady = debouncedQuery === input.trim();
  const hasResults =
    sections.collections.length > 0 ||
    sections.creators.length > 0 ||
    sections.products.length > 0;
  const hasDiscover = searchDiscoverHasContent(discover) || (loadedScope === scope && creators.length > 0);

  const productCollectionRows: CreatorProductShelf[][] = [];
  for (let i = 0; i < discover.productCollections.length; i += 2) {
    productCollectionRows.push(discover.productCollections.slice(i, i + 2));
  }

  const resultCount = selectedCategory === 'collection' ? sections.collections.length
    : selectedCategory === 'creator' ? sections.creators.length : sections.products.length;
  const searchLoad = resolveListLoadState({
    itemCount: resultCount,
    fetching: !queryReady || !activeTab.loaded || loading || activeTab.refreshing,
    fetchingMore: loadingMore,
    error: Boolean(error),
  });
  const discoverLoad = resolveListLoadState({
    itemCount: hasDiscover ? 1 : 0,
    fetching: discoverLoading,
    error: Boolean(discoverError),
  });

  const rows: ListRow[] = [];
  if (!hasQuery) {
    if (discoverLoad === 'skeleton') {
      rows.push({ key: 'skeleton_discover', kind: 'skeleton_discover' });
    } else {
      if (discoverError) rows.push({key: 'discovery-error', kind: 'status', text: discoverError, action: onRefresh});
      if (discover.posts.length > 0) {
        rows.push({ key: 'discover_posts', kind: 'discover_posts' });
      }
      if (loadedScope === scope && (creators.length || pendingCreators || creatorError)) rows.push({ key: 'discover_creators', kind: 'discover_creators' });
      if (discover.productCollections.length > 0) {
        rows.push({ key: 'discover_product_collections', kind: 'discover_product_collections' });
      }
      if (discover.products.length > 0) {
        rows.push({ key: 'discover_products', kind: 'discover_products' });
      }
      if (discoverLoad === 'empty' && !pendingCreators && !creatorError) {
        rows.push({ key: 'landing_empty', kind: 'landing_empty' });
      }
    }
  } else if (!queryReady || searchLoad === 'skeleton') {
    rows.push({ key: 'skeleton_search', kind: 'skeleton_search' });
  } else if (error && !hasResults) {
    rows.push({
      key: 'error',
      kind: 'status',
      text: error,
      action: () => void runSearch(debouncedQuery, selectedCategory, { force: true }),
    });
  } else if (zeroResult || (!loading && !hasResults)) {
    rows.push({
      key: 'empty',
      kind: 'status',
      text: `No ${selectedCategory}s for “${debouncedQuery}”`,
    });
  } else {
    if (error) rows.push({ key: 'banner-error', kind: 'status', text: error, action: onRefresh });
    const constraint = searchConstraintChipLabel(searchIntent, debouncedQuery);
    if (constraint && selectedCategory === 'product') {
      rows.push({ key: 'banner-constraint', kind: 'banner', text: constraint });
    }
    if (selectedCategory === 'collection') {
      for (let i = 0; i < sections.collections.length; i += resultColumns) {
        const collections = sections.collections.slice(i, i + resultColumns);
        rows.push({ key: `col-${collections.map(c => c.collectionId).join('-')}`, kind: 'collection_row', collections });
      }
    } else if (selectedCategory === 'creator') {
      for (const creator of sections.creators) rows.push({ key: `cre-${creator.userId}`, kind: 'creator', creator });
    } else {
      for (let i = 0; i < sections.products.length; i += resultColumns) {
        const products = sections.products.slice(i, i + resultColumns);
        rows.push({ key: `prod-${products.map(p => p.id).join('-')}`, kind: 'product_row', products });
      }
    }
    if (activeTab.moreError) {
      rows.push({ key: 'more-error', kind: 'status', text: activeTab.moreError,
        action: () => void runSearch(debouncedQuery, selectedCategory, {append: true}) });
    } else if (searchLoad === 'contentPaginating') {
      rows.push({ key: 'skeleton_more', kind: 'skeleton_more' });
    } else if (nextCursor || loadingMore) {
      rows.push({ key: 'footer', kind: 'footer' });
    }
  }

  const trackHeader = hasQuery ? undefined : (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    if (y > 80) setScrolled(true);
    else if (y <= tokens.space.xs) setScrolled(false);
  };

  const submit = (query: string) => {
    remember(query);
    replaceQuery(query);
    setDebouncedQuery(query.trim());
    setShowSuggestions(false);
    Keyboard.dismiss();
  };
  const showSearchAction = editing && showSuggestions && hasQuery;
  const suggesting = showSearchAction && suggestions.length > 0;

  return (
    <View style={[styles.root, { backgroundColor: tokens.color.canvasSoft }]}>
      <ExploreHeader value={input} editing={editing} compact={editing || hasQuery || scrolled}
        onChange={value => { replaceQuery(value); setShowSuggestions(true); }}
        onFocus={() => { setEditing(true); setShowSuggestions(true); }}
        onBlur={() => { setEditing(false); setShowSuggestions(false); }}
        onSubmit={() => submit(input)}
        onClose={() => { Keyboard.dismiss(); resetTypedSearch(); }} />
      {editing && !hasQuery && recent.length > 0 &&
        <RecentSearches items={recent} onSelect={submit} onRemove={remove} />}
      {showSearchAction && (
        <Pressable accessibilityRole="button" accessibilityLabel={`Search for “${input.trim()}”`}
          onPress={() => submit(input)}
          style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:tokens.space.sm,
            marginHorizontal:GUTTER,marginTop:tokens.space.xs}}>
          <Ionicons accessible={false} name="search-outline" size={ICON.inline} color={tokens.color.primary}/>
          <Text numberOfLines={1} style={[typeStyle(tokens,'tileTitle'),{flex:1,color:tokens.color.primary}]}>
            Search for “{input.trim()}”
          </Text>
        </Pressable>
      )}
      {hasQuery && !suggesting && <View style={{paddingHorizontal:GUTTER,paddingTop:tokens.space.searchTabsGap}}>
        <SearchResultsTabs selected={selectedCategory} onSelect={category => {
          Keyboard.dismiss();
          setShowSuggestions(false);
          setSelectedCategory(category);
        }} />
      </View>}
      {suggesting && <ScrollView style={{flex:1}} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{paddingHorizontal:GUTTER,paddingBottom:tokens.space.xs}}>
        {suggestions.map((s,i) => (
          <Pressable key={s.kind+'-'+i} accessibilityRole="button" onPress={() => onSuggestionPress(s)}
            style={({pressed}) => ({minHeight:48,flexDirection:'row',alignItems:'center',gap:tokens.space.sm,
              opacity:pressed ? tokens.motion.pressOpacity : 1})}>
            <Ionicons name={suggestionIcons[s.kind]} size={ICON.inline} color={tokens.color.primary}/>
            <Text style={[typeStyle(tokens,'tileTitle'),{flex:1}]} numberOfLines={1}>{s.text}</Text>
            <Text style={typeStyle(tokens,'tileMeta')}>{s.kind.charAt(0).toUpperCase()+s.kind.slice(1)}</Text>
          </Pressable>
        ))}
      </ScrollView>}
      <FlatList
        key={hasQuery ? JSON.stringify([input.trim(),selectedCategory]) : 'explore'}
        style={{flex:1,display:suggesting ? 'none' : 'flex'}}
        onScroll={trackHeader}
        onScrollEndDrag={trackHeader}
        onMomentumScrollEnd={trackHeader}
        scrollEventThrottle={32}
        data={rows}
        keyExtractor={(item) => item.key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.listContent,
          {
            paddingHorizontal: GUTTER,
            paddingTop: tokens.space.sm,
            paddingBottom: tokens.space.xxl,
            gap: hasQuery ? tokens.space.listGap : tokens.space.sectionGap,
          },
        ]}
        refreshControl={
          <RefreshControl refreshing={hasQuery ? activeTab.refreshing : refreshing} onRefresh={onRefresh} tintColor={text} />
        }
        onEndReached={suggesting ? undefined : onLoadMore}
        onEndReachedThreshold={0.4}
        onScrollBeginDrag={() => setShowSuggestions(false)}
        renderItem={({ item }) => {
          if (item.kind === 'discover_posts') {
            return (
              <View style={{ gap: tokens.space.headingGap }}>
                <SectionHeader title={SEARCH_DISCOVER_COPY.collections} />
                <ContentRail
                  gutter={GUTTER}
                  itemPitch={postCardWidth + railGap}
                  itemGap={railGap}
                >
                  {discover.posts.map((collection) => (
                    <View key={collection.collectionId} style={{ width: postCardWidth }}>
                      <PublicCollectionTile
                        aspectRatio={EXPLORE_ASPECT.collection}
                        collection={collection}
                        onPress={onDiscoverCollectionPress}
                      />
                    </View>
                  ))}
                </ContentRail>
              </View>
            );
          }
          if (item.kind === 'discover_creators') {
            if (pendingCreators && !creators.length) return <CreatorRailSkeleton />;
            return <DiscoverCreatorsSection explore items={creators} loading={false} error={discoverError ? null : creatorError} onRetry={retryCreators.current ?? onRefresh} />;
          }
          if (item.kind === 'discover_product_collections') {
            return (
              <View style={{ gap: tokens.space.headingGap }}>
                <SectionHeader title={SEARCH_DISCOVER_COPY.productCollections} />
                <View style={{ gap: GRID_GAP }}>
                  {productCollectionRows.map((row) => (
                    <View
                      key={row.map((s) => s.username).join('-')}
                      style={{ flexDirection: 'row', gap: GRID_GAP }}
                    >
                      {row.map((shelf) => (
                        <View key={shelf.username} style={{ width: categoryCardWidth }}>
                          <StashCategoryCard
                            adaptivePreview aspectRatio={EXPLORE_ASPECT.shelf}
                            avatarUrl={shelf.avatarUrl}
                            category={creatorProductShelfToStashCategoryCard(shelf)}
                            metaLabel={creatorProductShelfMetaLabel(shelf)}
                            onPress={() => onProductCollectionPress(shelf)}
                          />
                        </View>
                      ))}
                      {row.length === 1 ? <View style={{ width: categoryCardWidth }} /> : null}
                    </View>
                  ))}
                </View>
              </View>
            );
          }
          if (item.kind === 'discover_products') {
            return (
              <View style={{ gap: tokens.space.headingGap }}>
                <SectionHeader title={SEARCH_DISCOVER_COPY.recentProducts} />
                <ContentRail
                  gutter={GUTTER}
                  itemPitch={productCardWidth + railGap}
                  itemGap={railGap}
                >
                  {discover.products.map((product) => (
                    <View key={product.id} style={{ width: productCardWidth }}>
                      <ProductCard
                        product={product}
                        variant="related" compactRail mediaAspect={EXPLORE_ASPECT.featured}
                        onBuy={product.catalogProductId ? onBuy : undefined}
                        showIndexPrice
                        onPress={onProductPress}
                        onAddToCart={product.catalogProductId ? onAddToCart : undefined}
                      />
                    </View>
                  ))}
                </ContentRail>
              </View>
            );
          }
          if (item.kind === 'landing_empty') {
            return (
              <EmptyState icon="compass-outline" title="Discover" body={SEARCH_DISCOVER_COPY.emptyHint} />
            );
          }
          if (item.kind === 'banner') {
            return (
              <View
                style={[
                  styles.banner,
                  {
                    ...outlineCardChrome(tokens),
                    borderRadius: tokens.radius.lg,
                    paddingHorizontal: tokens.space.sm,
                    paddingVertical: tokens.space.xs,
                  },
                ]}
              >
                <Text style={[typeStyle(tokens, 'tileMeta'), { textAlign: 'center' }]}>
                  {item.text}
                </Text>
              </View>
            );
          }
          if (item.kind === 'skeleton_discover') {
            return <SearchDiscoverSkeleton />;
          }
          if (item.kind === 'skeleton_search') {
            return <SearchResultsSkeleton entityType={selectedCategory} />;
          }
          if (item.kind === 'skeleton_more') {
            return <SearchMoreSkeleton entityType={selectedCategory} />;
          }
          if (item.kind === 'status') {
            return item.action ? <FailureState error={item.text} variant="inline" onRetry={item.action} /> : <EmptyState icon="search-outline" title={item.text} body="Try another name or keyword." />;
          }
          if (item.kind === 'collection_row') {
            return <View style={{ flexDirection: 'row', gap: GRID_GAP }}>
              {item.collections.map(collection => <View key={collection.collectionId} style={{ width: resultCardWidth }}>
                <CollectionTile aspectRatio={EXPLORE_ASPECT.collectionResult} collection={collection} onPress={onCollectionPress} />
              </View>)}
            </View>;
          }
          if (item.kind === 'creator') {
            return (
              <View style={styles.cardWrap}>
                <CreatorCard creator={item.creator} onPress={onCreatorPress} />
              </View>
            );
          }
          if (item.kind === 'product_row') {
            return <View style={{ flexDirection: 'row', gap: GRID_GAP }}>
              {item.products.map(product => <View key={product.id} style={{ width: resultCardWidth }}>
                <ProductCard product={product} variant="related" mediaAspect={EXPLORE_ASPECT.product} showIndexPrice onPress={onProductPress}
                  onAddToCart={product.catalogProductId ? onAddToCart : undefined}
                  onBuy={product.catalogProductId ? onBuy : undefined} />
              </View>)}
            </View>;
          }
          return <View style={styles.footer} />;
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: {},

  banner: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  statusBlock: {
    paddingTop: 40,
    alignItems: 'center',
    gap: METRICS.space.sm,
  },
  tileWrap: {
    width: '100%',
    maxWidth: 220,
    alignSelf: 'flex-start',
  },
  cardWrap: {
    width: '100%',
  },
  footer: {
    paddingVertical: METRICS.space.md,
    alignItems: 'center',
  },
});
