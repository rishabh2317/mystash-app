import { PrivateProductThumbnail } from '@/components/commerce/PrivateProductThumbnail';
import { readFailure } from '@/src/ui/apiFailure';
import { responsiveLayout, shopColumns, tileWidthFor } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { SPACING } from '@/src/theme/spacing';
import {useStashProductPages,type StashProduct} from '@/src/hooks/useStashProductPages';
import { Ionicons } from '@expo/vector-icons';
import { StashScrollFrame, StashScrollList, StashStaticContent } from '@/components/commerce/StashScrollFrame';
import { StashTabs } from '@/components/commerce/StashTabs';
import { StashFilters } from '@/components/commerce/StashFilters';
import { StashCardMenus } from '@/components/commerce/CardMediaActions';
import { EmptyState } from '@/components/status/EmptyState';
import {PrivateProductFindingCard} from '@/components/commerce/PrivateProductFindings';
import type { PrivateFinding } from '@/backend/src/user-import/find/contract';
import {usePublicStashOwner} from '@/src/public-stash/usePublicStashOwner';
import {PublicStashControls,PublicationMenu} from '@/components/public-stash/PublicStashControls';
import { FailureState } from '@/components/status/FailureState';
import { createPlacesRequestScope } from '@/src/ui/placesRequestScope';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';

import { FIND_ROUTES } from '@/src/ui/find';
import { METRICS, myStashChrome, STASH_HEADER, FIND_ACTION_INK } from '@/src/theme/tokens';
import { TopBar } from '@/components/chrome/TopBar';
import { collectionReelPath } from '@/src/ui/collectionLayout';
import { PrivateOriginalModal } from '@/components/find/PrivateFindImage';
import { stashCapturePreviewId } from '@/src/ui/stashSourceResults';
import { ProductCard } from '@/components/commerce/ProductCard';
import { CartPurchaseConfirmModal } from '@/components/commerce/CartPurchaseConfirmModal';
import { StashRecentProducts } from '@/components/commerce/StashRecentProducts';
import { SavedFindsCard } from '@/components/commerce/SavedFindsCard';
import { StashSignedOutState } from '@/components/commerce/StashSignedOutState';
import { StashHomeSkeleton } from '@/components/commerce/StashHomeSkeleton';
import { StashPlacesContent } from '@/components/place/StashPlacesContent';
import { PlaceSourceVideoModal } from '@/components/place/PlaceSourceVideoModal';
import { FeedProductSheet } from '@/components/feed/FeedProductSheet';
import { placeSourcePreview, withPlaceSourceVideos } from '@/src/ui/placeSourceVideo';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useImportSharesPoll } from '@/src/hooks/useImportSharesPoll';
import { findApi } from '@/src/services/findApi';
import type { FindItem } from '@/src/services/findClient';
import { PlacesApiError, fetchPlaces, removePlaceSave } from '@/src/services/placesApi';
import { screenTitleStyle, typeStyle } from '@/src/theme/typography';
import type { PlaceSourceVideo, PlaceStashItem,PlaceStashPage } from '@/src/types/placeStash';
import type { Product } from '@/src/mocks/videos';
import {
  BAG_PROGRESS_COPY,
  bagHasInFlightShares,
  formatStashCategoryTitle,
  type BagItemView,
} from '@/src/ui/bag';
import { BAG_COPY } from '@/src/ui/contracts';
import { productPagePath } from '@/src/ui/productPage';
import { resolveListLoadState } from '@/src/ui/contentLoadState';
import {
  DEFAULT_STASH_SEGMENT,
  STASH_PLACES_COPY,
  STASH_SEGMENT,
  stashContentTab,
  type StashSegment,
} from '@/src/ui/stashPlaces';

import { TextInput } from '@/components/ui/TextInput';
import { SEARCH_DEBOUNCE_MS } from '@/src/state/searchResultSession';
import { CartApiError, fetchStashSearch } from '@/src/services/cartApi';
import { hydratePlaceStashPage } from '@/src/ui/stashPlaces';

const searchEnabled = process.env.EXPO_PUBLIC_STASH_SEARCH_ENABLED === 'true';
const GUTTER = SPACING.screenGutter;
const GRID_GAP = SPACING.gridGap;

function GridSeparator() {
  return <View style={{height: GRID_GAP}} />;
}

export default function StashScreen() {
  const router = useRouter();
  const { segment } = useLocalSearchParams<{ segment?: string }>();
  const { tokens } = useThemeMode();
  const tabBarHeight = useBottomTabBarHeight();
  const dimensions = useWindowDimensions();
  const { width: screenWidth, fontScale } = dimensions;
  const [listWidth, setListWidth] = useState(screenWidth);
  const gridWidth = Math.min(screenWidth, listWidth);
  const columns = shopColumns(gridWidth, fontScale);
  const { stack } = responsiveLayout(dimensions);
  const { user, loading: authLoading } = useAuth();
  const {
    revision,
    itemCount,
    status,
    errorMessage,
    refresh,
    removeItem,
    purchaseConfirmVisible,
    confirmationTitle,
    awaitingConfirmationProductId,
    resolvePurchaseConfirmation,
  } = useCart();
  const [shopping, setShopping] = useState<(Product & { previewId: string | null }) | null>(null);
  const [selectedSources, setSelectedSources] = useState<PlaceSourceVideo[] | null>(null);
  const [photo, setPhoto] = useState<{ owner: string; id: string } | null>(null);
  const [sourceRevision, setSourceRevision] = useState(0);
  const accountRef = useRef(user?.id); accountRef.current = user?.id;
  const removingPlace = useRef(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [stashTab, setStashTab] = useState<StashSegment>(DEFAULT_STASH_SEGMENT);
  const [draft,setDraft] = useState({owner:user?.id,text:''});
  const [settled,setSettled] = useState(draft);
  useEffect(() => {
    setDraft(previous => previous.owner === user?.id ? previous : {owner:user?.id,text:''});
  }, [user?.id]);
  const input = draft.owner===user?.id ? draft.text : '';
  const query = settled.owner===user?.id && input.trim() ? settled.text.trim() : '';
  const typing = query!==input.trim();
  useEffect(()=>{
    if(!input.trim()) { setSettled({owner:user?.id,text:''}); return; }
    const timer=setTimeout(()=>setSettled({owner:user?.id,text:input}),SEARCH_DEBOUNCE_MS);
    return ()=>clearTimeout(timer);
  },[input,user?.id]);
  const publicOwner=usePublicStashOwner(true);
  const {settings:publicationSettings,refresh:refreshPublication}=publicOwner;
  const [placeChoice,setPlaceChoice]=useState<{owner:string;category:string|null}|null>(null);
  const placeFilter=user && user.id===placeChoice?.owner?placeChoice.category:null;
  type PlacesData=PlaceStashPage & {owner:string;category:string|null;query:string};
  const [placesData,setPlacesData]=useState<PlacesData|null>(null);
  const placesLatest=useRef(placesData);placesLatest.current=placesData;
  const [placeSummary,setPlaceSummary]=useState<{owner:string;page:PlaceStashPage}|null>(null);
  const summaryRequest=useRef(0);
  const retryPlacePage = useRef(false);
  const refreshPlaceSummary=useCallback(async()=>{
    if(!user) return;
    const owner=user.id,ticket=++summaryRequest.current;
    try {
      const page=await fetchPlaces({limit:1,view:'summary'},owner);
      if(summaryRequest.current===ticket && accountRef.current===owner) setPlaceSummary({owner,page});
    } catch(error) {
      if(summaryRequest.current===ticket && accountRef.current===owner){retryPlacePage.current=false;setPlacesError(error);setPlacesStatus('error');}
    }
  },[user]);
  const placesBusy=useRef(false);
  const visiblePlaces=placesData?.owner===user?.id && placesData?.category===placeFilter && placesData?.query===query?placesData:null;
  const placeItems=visiblePlaces?.items??[];
  const placePublications=useMemo(()=>new Map([...(visiblePlaces?.publications??[]),...(publicationSettings?.places??[])].map(p=>[p.membershipId,p])),[visiblePlaces,publicationSettings]);
  const scopeRef = useRef<ReturnType<typeof createPlacesRequestScope> | null>(null);
  if (!scopeRef.current) scopeRef.current = createPlacesRequestScope();
  const placesScope = scopeRef.current;
  placesScope.setAccount(user?.id);
  const [placesStatus, setPlacesStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [placesError,setPlacesError]=useState<unknown>(null);
  const [placesRefreshing, setPlacesRefreshing] = useState(false);

  const loadPlaces = useCallback(async (mode: 'initial' | 'refresh' | 'more' = 'initial') => {
    if (!user) return;
    const accountId = user.id;
    const prior=placesLatest.current;
    let append=mode==='more';
    if(append && (placesBusy.current || prior?.owner!==accountId || prior.category!==placeFilter || prior.query!==query || !prior.nextCursor)) return;
    placesBusy.current=true;
    const ticket = placesScope.begin();
    const current = () => placesScope.isCurrent(ticket);
    if (mode === 'refresh') setPlacesRefreshing(true);
    else setPlacesStatus((s) => (s === 'ready' ? 'ready' : 'loading'));
    try {
      const cursor=append?prior?.nextCursor??undefined:undefined;
      const read=(after?:string)=>query ? fetchStashSearch(accountId,'places',query,placeFilter,after??null).then(hydratePlaceStashPage) : fetchPlaces({limit:24,category:placeFilter??undefined,cursor:after,
        ...(placeFilter?{facets:true}:{view:'window' as const})},accountId);
      let page:PlaceStashPage;
      try {page=await read(cursor);}
      catch(error) {
        if(!(error instanceof PlacesApiError || error instanceof CartApiError) || error.statusCode!==409 || !current()) throw error;
        append=false;page=await read();
      }
      if(append && cursor && cursor===page.nextCursor) throw new Error('Places cursor did not advance');
      if (!current()) return;
      const rows=new Map((append?prior?.items:[])?.map(p=>[p.saveId??p.id,p]));
      for(const row of page.items) rows.set(row.saveId??row.id,row);
      const next={...page,owner:accountId,category:placeFilter,query,items:[...rows.values()],
        publications:[...(append?prior?.publications??[]:[]),...page.publications??[]]};
      placesLatest.current=next;setPlacesData(next);
      setPlacesStatus('ready');
      if(!query && page.facets) {summaryRequest.current++;setPlaceSummary({owner:accountId,page});}
      else if(!append && !query) void refreshPlaceSummary();
    } catch (error) {
      if (!current()) return;
      retryPlacePage.current = append;
      if (!readFailure(error, 'Couldn’t load places.').retain) {
        placesLatest.current = null;
        setPlacesData(null);
        retryPlacePage.current = false;
      }
      setPlacesError(error);
      setPlacesStatus('error');
    } finally {
      if (current()) {placesBusy.current=false;setPlacesRefreshing(false);}
    }
  }, [placesScope, user,placeFilter,query,refreshPlaceSummary]);

  const onBecameReady = useCallback(() => {
    setSourceRevision(n => n + 1);
    void refresh();
    if (stashTab === STASH_SEGMENT.places) void loadPlaces('refresh');
  }, [loadPlaces, refresh, stashTab]);
  const { shares, loaded: sharesLoaded, refresh: refreshShares } = useImportSharesPoll({
    enabled: Boolean(user),
    onBecameReady,
  });

  const [filter,setFilter]=useState<{owner:string;key:string|null}|null>(null);
  const activeFilter=filter?.owner===user?.id?filter?.key??null:null;
  const pages=useStashProductPages(stashTab===STASH_SEGMENT.products?user?.id:undefined,activeFilter,revision+sourceRevision,query);
  const stashProducts=useMemo(() => pages.state?.rows ?? [], [pages.state?.rows]);
  const publicationMap=useMemo(()=>new Map([...(pages.state?.publications??[]),...(publicationSettings?.products??[])].map(p=>[p.membershipId,p])),[pages.state?.publications,publicationSettings]);
  const bagItems=useMemo(()=>stashProducts.filter((row):row is BagItemView=>!('finding' in row)),[stashProducts]);
  const privateFindings=useMemo(()=>stashProducts.flatMap(row=>'finding' in row?[row.finding]:[]),[stashProducts]);
  const categories=pages.categories.map(key=>({key,title:formatStashCategoryTitle(key)}));
  const privateFindingsLoading=!pages.state?.loaded;
  const looking = bagHasInFlightShares(shares);
  const [productSources, setProductSources] = useState<{ owner: string; items: FindItem[] } | null>(null);
  const sourceMap = useMemo(() => new Map((productSources?.owner === user?.id ? productSources?.items : [])?.map(item => [item.id, item])), [productSources, user?.id]);
  const sourceCache=useRef<{owner:string;rows:Map<string,FindItem>}|null>(null);
  const sourceIds = JSON.stringify([...new Set([
    ...bagItems.map(item => item.userImportId),
    ...privateFindings.map(item => item.importId),
    ...placeItems.flatMap(item => [item.source?.userImportId, ...(item.sources ?? []).map(source => source.userImportId)]),
  ].filter((id): id is string => Boolean(id)))].sort());
  useEffect(() => {
    const owner = user?.id;
    if (!owner) { sourceCache.current=null;setProductSources(null); return; }
    let cancelled = false;
    // The polling head is bounded. Resolve attributed older saves through the
    // existing owned batch API, rather than guessing a video URL or paging history.
    void (async () => {
      if(sourceCache.current?.owner!==owner) sourceCache.current={owner,rows:new Map()};
      const cache=sourceCache.current.rows;
      const ids:string[]=JSON.parse(sourceIds);
      const missing=ids.filter(id=>!cache.has(id));
      for (let index=0;index<missing.length;index+=100) {
        const result=await findApi.batch(missing.slice(index,index+100),owner);
        if(cancelled || accountRef.current!==owner) return;
        for(const item of result.items) cache.set(item.id,item);
      }
      if(!cancelled && accountRef.current===owner) {
        const keep=new Set(ids);
        for(const key of cache.keys()) if(!keep.has(key)) cache.delete(key);
        setProductSources({owner,items:[...cache.values()]});
      }
    })().catch(() => { /* Existing import history remains usable when enrichment is offline. */ });
    return () => { cancelled = true; };
  }, [sourceIds, user?.id]);

  const confirmTitle = useMemo(() => {
    if (!awaitingConfirmationProductId) return null;
    return (
      confirmationTitle ?? bagItems.find((item) => item.catalogProductId === awaitingConfirmationProductId)?.title ??
      bagItems.find((item) => item.productId === awaitingConfirmationProductId)?.title ??
      null
    );
  }, [awaitingConfirmationProductId, bagItems, confirmationTitle]);

  const onOpenProduct = useCallback(
    (item: BagItemView, sourceType?: string | null) => {
      router.push(
        productPagePath(item.productId, {
          collectionId: item.source?.collectionId,
          creatorOffer: item.source?.creatorOffer,
          collectionTagId: item.source?.collectionProductTagId,
          contentSourceId: item.contentSourceId,
          userImportId: item.userImportId,
          sourceType,
        }) as Href,
      );
    },
    [router],
  );

  const onRemove = useCallback(
    (item: BagItemView) => {
      const owner = user?.id;
      if (!owner) return;
      Alert.alert(BAG_COPY.removeFromBag, `Remove ${item.title} from your Stash?${publicationMap.get(item.cartItemId)?.published?" This also removes it from Public Stash.":""}`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            if (accountRef.current !== owner) return;
            setActionError(null);
            void removeItem(item.productId, 'user_remove').then(refreshPublication).catch(() => {
              if (accountRef.current === owner) setActionError(BAG_COPY.removeError);
            });
          },
        },
      ]);
    },
    [removeItem, user?.id, publicationMap, refreshPublication],
  );

  const confirmRemoveFinding = (finding: PrivateFinding) => {
    const owner = user?.id;
    if (!owner) return;
    Alert.alert('Remove from My Stash?', `Remove ${finding.title} from your Stash?`, [
      {text:'Cancel', style:'cancel'}, {text:'Remove', style:'destructive', onPress: async () => {
        if (accountRef.current !== owner) return;
        try {
          await findApi.removeFinding(finding.id, owner);
          if (accountRef.current === owner) setSourceRevision(n => n + 1);
        } catch {
          if (accountRef.current === owner) setActionError(BAG_COPY.removeError);
        }
      }},
    ]);
  };

  const onRemovePlace = (item: PlaceStashItem) => {
    const owner = user?.id;
    const ids = [...new Set(item.groupedSaveIds?.length ? item.groupedSaveIds : item.saveId ? [item.saveId] : [])];
    if (!owner || !ids.length || removingPlace.current) return;
    Alert.alert('Remove from My Stash?', `Remove ${item.name} from your Stash?${ids.some(id=>placePublications.get(id)?.published)?" This also removes it from Public Stash.":""}`, [
      { text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => { void (async () => {
        if (accountRef.current !== owner || removingPlace.current) return;
        removingPlace.current = true; setActionError(null);
        try { for (const id of ids) await removePlaceSave(id, owner); }
        catch { if (accountRef.current === owner) setActionError('Couldn’t remove this place. Please try again.'); }
        finally {
          removingPlace.current = false;
          if (accountRef.current === owner) { setSourceRevision(n => n + 1); await loadPlaces('refresh'); await publicOwner.refresh(); }
        }
      })(); } },
    ]);
  };

  const onBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }, [router]);

  useEffect(() => {
    placesScope.invalidate();
    summaryRequest.current++;setPlaceSummary(null);
    setPlacesData(null);
    setPlacesStatus('idle');
    setPlacesRefreshing(false);
    setShopping(null); setSelectedSources(null); setPhoto(null);
  }, [placesScope, user?.id]);

  useEffect(() => {
    if (segment === STASH_SEGMENT.places) {
      setStashTab(STASH_SEGMENT.places);
    }
  }, [segment]);

  const onPlaceSearch = useCallback((url: string) => {
    void Linking.openURL(url).catch(() => {
      Alert.alert('Places', STASH_PLACES_COPY.openError);
    });
  }, []);

  const onStashTabChange = useCallback(
    (next: StashSegment) => {
      setStashTab(next);
    },
    [],
  );

  useFocusEffect(
    useCallback(() => {
      if (!user || stashTab !== STASH_SEGMENT.places) return undefined;
      void loadPlaces();
      return () => { placesScope.invalidate(); };
    }, [loadPlaces, placesScope, stashTab, user]),
  );

  const contentTab = stashContentTab(stashTab);

  /** Product and place cards share the same independent media actions. */
  const renderRelatedGrid = (list: StashProduct[], header: React.ReactNode) => {
    const gridCardWidth = tileWidthFor(gridWidth - GUTTER * 2, columns, GRID_GAP);
    return <StashScrollList key={columns} data={list} numColumns={columns}
      onLayout={({nativeEvent: {layout}}) => { if (layout.width > 0) setListWidth(layout.width); }} keyExtractor={item => item.cartItemId}
      onEndReached={()=>{if(!pages.state?.error) void pages.more();}} onEndReachedThreshold={0.4}
      ListFooterComponent={pages.state?.error
        ? <FailureState variant="inline" error={pages.state.error} onRetry={()=>void (pages.state?.retryMore ? pages.more() : pages.refresh())} />
        : pages.facetError ? <FailureState variant="inline" error={pages.facetError} onRetry={pages.retryFacets} /> : null}
      initialNumToRender={8} maxToRenderPerBatch={8} windowSize={5}
      contentContainerStyle={{...scrollPad, paddingHorizontal: GUTTER}}
      ItemSeparatorComponent={GridSeparator}
      ListHeaderComponentStyle={{paddingBottom: tokens.space.actionHeadingGap}}
      ListFooterComponentStyle={{paddingTop: tokens.space.listGap}}
      columnWrapperStyle={columns > 1 ? {gap: GRID_GAP} : undefined} ListHeaderComponent={<>{header}</>}
      showsVerticalScrollIndicator={false}
      renderItem={({item}) => {
          if ('finding' in item) {
            const finding = item.finding;
            const capture = finding.importId ? sourceMap.get(finding.importId) : undefined;
            const video = capture?.sourceUrl ? { url: capture.sourceUrl, thumbnailUrl: capture.thumbnailUrl } : null;
            return <View key={item.cartItemId} style={{ width: gridCardWidth }}>
              <PrivateProductFindingCard finding={finding} sourceImage={capture?.sourceType === 'image'}
                onOpenSource={capture?.sourceType === 'image' && user ? () => setPhoto({owner:user.id,id:capture.id})
                  : video && placeSourcePreview(video) ? () => setSelectedSources([video]) : undefined}
                onRemove={() => confirmRemoveFinding(finding)} />
            </View>;
          }
          const share = shares.find(source => source.importId === item.userImportId && source.contentSourceId === item.contentSourceId);
          const capture = item.userImportId ? sourceMap.get(item.userImportId) : undefined;
          const ownedSource = capture && capture.contentSourceId === item.contentSourceId ? capture : null;
          const collectionId = item.source?.collectionId;
          const previewId = stashCapturePreviewId(ownedSource ?? null, item.product);
          const url = ownedSource?.sourceUrl ?? share?.sourceUrl;
          const source = url && placeSourcePreview({ url, thumbnailUrl: item.imageUrl })
            ? { url, thumbnailUrl: item.imageUrl } : null;
          return <View key={item.cartItemId} style={{ width: gridCardWidth }}>
            <ProductCard product={item.product} variant="related" showIndexPrice onPress={() => onOpenProduct(item, ownedSource?.sourceType)}
              relatedImage={previewId ? <PrivateProductThumbnail id={previewId} contentFit="cover" style={{ width: '100%', aspectRatio: 1 }} /> : undefined}
              mediaOverlay={<PublicationMenu owner={publicOwner} kind="product" publication={publicationMap.get(item.cartItemId)} />}
              onRemove={() => onRemove(item)} sourceImage={ownedSource?.sourceType === 'image'}
              onOpenSource={ownedSource?.sourceType === 'image' && user ? () => setPhoto({owner:user.id,id:ownedSource.id})
                : source ? () => setSelectedSources([source])
                : collectionId ? () => router.push(collectionReelPath(collectionId) as Href) : undefined}
              onBuy={() => setShopping({ sourceCollectionId: collectionId,
                creatorOffer: item.source?.creatorOffer || !!item.source?.collectionProductTagId,
                collectionTagId: item.source?.collectionProductTagId ?? undefined, id: item.productId, catalog_product_id: item.product.catalogProductId ?? undefined, previewId, name: item.title, image: item.product.heroImage || item.product.galleryImages[0] || item.imageUrl || '', price: item.product.price ?? '' })} />
          </View>;
      }} />;
  };

  const topTitle = BAG_COPY.yourStash;
  const scrollPad = {
    paddingTop: SPACING.xs,
    paddingBottom: tabBarHeight + tokens.space.lg,
  };

  const findInk = FIND_ACTION_INK[tokens.mode];
  const findMore = <Pressable accessibilityRole="link" accessibilityLabel="Find more" onPress={()=>router.navigate(FIND_ROUTES.home)}
    style={{minHeight:44,alignSelf:'flex-end',flexDirection:'row',alignItems:'center',gap:tokens.space.xxs}}>
    <Ionicons accessible={false} name="sparkles-outline" size={ICON.metadata} color={findInk}/>
    <Text style={[typeStyle(tokens,'caption'),{color:findInk,fontFamily:tokens.fontFamily.medium}]}>Find more</Text>
    <Ionicons accessible={false} name="arrow-forward-outline" size={ICON.metadata} color={findInk}/>
  </Pressable>;

  const body = (() => {
    if (authLoading) {
      return (
        <StashHomeSkeleton columns={columns} />
      );
    }

    if (!user) {
      return <StashSignedOutState onSignIn={() => router.push({pathname: FIND_ROUTES.signIn, params: {from: 'stash'}})} />;
    }

    if (typing) return <StashStaticContent><ActivityIndicator accessibilityLabel="Searching your Stash" /></StashStaticContent>;
    if (contentTab === STASH_SEGMENT.places) {
      return (
        <StashPlacesContent findMore={findMore}
          error={placesError}
          key={user.id}
          searching={Boolean(query)}
          items={withPlaceSourceVideos(placeItems, shares)}
          status={query && !visiblePlaces && placesStatus!=='error'?'loading':placesStatus}
          page={{filter:placeFilter,setFilter:category=>setPlaceChoice({owner:user.id,category}),
            categories:placeSummary?.owner===user.id?placeSummary.page.facets??[]:[],total:(placeSummary?.owner===user.id?placeSummary.page.displayItemCount:undefined)??placeItems.length,
            more:()=>{if(placesStatus!=='error') void loadPlaces('more');}}}
          refreshing={placesRefreshing}
          bottomInset={tabBarHeight}
          onRefresh={() => { void loadPlaces('refresh'); void refreshShares(); setSourceRevision(n => n + 1); }}
          onRetry={() => void loadPlaces(retryPlacePage.current && visiblePlaces?.nextCursor ? 'more' : placeItems.length ? 'refresh' : 'initial')}
          onSearch={onPlaceSearch}
          sourceImageFor={item => {
            for (const origin of [...(item.source ? [item.source] : []), ...(item.sources ?? [])]) {
              const capture = sourceMap.get(origin.userImportId);
              if (capture?.sourceType === 'image' && capture.contentSourceId === origin.contentSourceId) return capture.id;
            }
          }}
          onOpenImage={id => setPhoto({ owner: user.id, id })}
          onRemove={onRemovePlace}
          renderPublication={publicOwner.enabled?item=><PublicationMenu owner={publicOwner} kind="place" publication={placePublications.get(item.saveId??'')}/>:undefined}
        />
      );
    }

    const productsLoad = resolveListLoadState({
      itemCount: stashProducts.length,
      fetching: (privateFindingsLoading || (status === 'loading' && !looking) || !sharesLoaded) && stashProducts.length === 0,
      error: Boolean(pages.state?.error) || status === 'error',
    });
    if (productsLoad === 'skeleton') {
      return <StashStaticContent><StashHomeSkeleton columns={columns} /></StashStaticContent>;
    }

    if ((pages.state?.error || status === 'error') && stashProducts.length === 0) {
      return <StashStaticContent><FailureState error={pages.state?.error??errorMessage} title={BAG_COPY.loadError} onRetry={()=>{void pages.refresh();void refresh();}} fill /></StashStaticContent>;
    }

    if (query && stashProducts.length===0) return <StashStaticContent><EmptyState icon="search-outline" title="No matching products" body="Try another name, brand, or category." /></StashStaticContent>;
    if (stashProducts.length === 0 && !looking && !activeFilter && !pages.state?.cursor && !pages.facetError) {
      return (
        <StashStaticContent><View style={{ paddingHorizontal: GUTTER }}>{findMore}<EmptyState icon="bag-outline" title={BAG_COPY.empty}
          body={BAG_COPY.emptyHint} action={BAG_COPY.continueDiscovering} onAction={() => router.replace('/(tabs)')} /></View></StashStaticContent>
      );
    }

    return <StashRecentProducts searching={Boolean(query)} findMore={findMore} key={user?.id} items={stashProducts} categories={categories}
      selected={activeFilter} onSelect={key=>{if(user)setFilter({owner:user.id,key});}}
      renderGrid={renderRelatedGrid} banner={looking && itemCount === 0 ? (
          <View style={[styles.banners, { paddingHorizontal: GUTTER }]}>
            <ActivityIndicator color={tokens.color.primary} />
            <Text
              style={[
                typeStyle(tokens, 'bodyMuted'),
                { marginTop: tokens.space.sm },
              ]}
            >
              {BAG_PROGRESS_COPY.looking}
            </Text>
          </View>
        ) : null} />;
  })();

  const palette = STASH_HEADER[tokens.mode];
  const titleBar = <TopBar
        mode="page" includeTopInset={!user || authLoading}
        title={topTitle}
        showBack={false}
        showBag={false}
        onBack={onBack}
      />;
  return (
    <View style={[styles.screen, { backgroundColor: tokens.color.canvasSoft }]}>
      {user && !authLoading ? <StashScrollFrame key={user.id} header={
        <View style={{paddingHorizontal:GUTTER,paddingTop:tokens.space.sm,paddingBottom:tokens.space.xs,flexDirection:stack?'column':'row',alignItems:stack?'flex-start':'center',justifyContent:'space-between',gap:tokens.space.xs}}>
          <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}
            style={[screenTitleStyle(tokens, screenWidth), {flexShrink:1, color:myStashChrome(tokens).ink}]}>{topTitle}</Text>
          <PublicStashControls owner={publicOwner} products={bagItems}/>
        </View>
      } saved={<View style={{paddingTop:tokens.space.xs,paddingBottom:tokens.space.md}}>
        <SavedFindsCard key={user.id} owner={user.id} revision={`${revision}:${sourceRevision}`} onOpen={()=>router.push('/stash/saved-finds' as Href)}/>
      </View>} search={<View style={{paddingHorizontal:GUTTER,paddingVertical:tokens.space.xs}}>
          <View style={{flexDirection:'row',alignItems:'center',gap:tokens.space.xs,minHeight:44,
              paddingHorizontal:tokens.space.sm,borderRadius:tokens.radius.input,backgroundColor:palette.search}}>
            <Ionicons accessible={false} name="search-outline" size={ICON.inline} color={palette.hint}/>
            {searchEnabled ? <TextInput accessibilityLabel="Search your Stash" value={input} placeholder="Search your Stash"
              returnKeyType="search" maxLength={160} autoCorrect={false} placeholderTextColor={palette.hint}
              style={[typeStyle(tokens,'body'),{flex:1,minHeight:44,color:palette.searchInk}]} onChangeText={text=>setDraft({owner:user.id,text})}/>
              : <Text accessibilityState={{disabled:true}} style={[typeStyle(tokens,'bodyMuted'),{color:palette.hint,flexShrink:1}]}>Search your Stash</Text>}
            {!!input && <Pressable accessibilityRole="button" accessibilityLabel="Clear Stash search" onPress={()=>setDraft({owner:user.id,text:''})}
              style={{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'}}>
              <Ionicons name="close-circle" size={ICON.toolbar} color={palette.hint}/></Pressable>}
          </View>
        </View>} controls={<View style={{paddingHorizontal:GUTTER,paddingTop:tokens.space.searchTabsGap - tokens.space.xs,paddingBottom:tokens.space.xxs}}>
          <StashTabs active={stashTab} onChange={onStashTabChange}>
            <StashFilters key={user.id+':'+stashTab} places={stashTab===STASH_SEGMENT.places}
              categories={stashTab===STASH_SEGMENT.places?(placeSummary?.owner===user.id?placeSummary.page.facets??[]:[]):categories}
              selected={stashTab===STASH_SEGMENT.places?placeFilter:activeFilter}
              onApply={key=>stashTab===STASH_SEGMENT.places?setPlaceChoice({owner:user.id,category:key}):setFilter({owner:user.id,key})}/>
          </StashTabs>
        {actionError ? <FailureState error={actionError} variant="inline" actionLabel="Dismiss" onRetry={()=>setActionError(null)} /> : null}
      </View>}>
        <StashCardMenus.Provider value>{body}</StashCardMenus.Provider>
      </StashScrollFrame> : <>{titleBar}{body}</>}
      <FeedProductSheet
        thumbnail={shopping?.previewId ? <PrivateProductThumbnail id={shopping.previewId} contentFit="cover" style={StyleSheet.absoluteFill} /> : undefined}
        video={null} product={shopping} shoppingProductId={shopping?.id} visible={Boolean(shopping)} onClose={() => setShopping(null)} />
      {photo && photo.owner === user?.id && <PrivateOriginalModal id={photo.id} onClose={() => setPhoto(null)} />}
      {selectedSources?.[0] ? <PlaceSourceVideoModal key={selectedSources[0].url} source={selectedSources[0]} sources={selectedSources} onClose={() => setSelectedSources(null)} /> : null}
      <CartPurchaseConfirmModal
        visible={purchaseConfirmVisible}
        productTitle={confirmTitle}
        onYes={() => {
          void resolvePurchaseConfirmation(true).catch(() => {
            setActionError(BAG_COPY.updateError);
          });
        }}
        onNo={() => {
          void resolvePurchaseConfirmation(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  banners: { gap: SPACING.listGap, marginBottom: SPACING.md },
  banner: { flexDirection: 'row', alignItems: 'center' },
  section: { marginBottom: SPACING.sectionGap },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: METRICS.space.sm,
  },
  cta: {
    marginTop: METRICS.space.controlInset,
    paddingHorizontal: 22,
    paddingVertical: 13,
  },
});
