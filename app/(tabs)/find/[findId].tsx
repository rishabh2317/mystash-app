import React, { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect, type Href } from 'expo-router';
import { OverflowMenu } from '@/components/chrome/OverflowMenu';
import { TopBar } from '@/components/chrome/TopBar';
import { ActionButton } from '@/components/ui/ActionButton';
import { Text } from '@/components/ui/Text';
import { FindDetailView } from '@/components/find/FindDetailView';
import { FeedProductSheet } from '@/components/feed/FeedProductSheet';
import { useAuth } from '@/contexts/AuthContext';
import { useThemeMode } from '@/contexts/ThemeContext';
import { useFindDetail } from '@/src/hooks/useFindDetail';
import { findApi } from '@/src/services/findApi';
import { FIND_ROUTES, safeFindUrl } from '@/src/ui/find';
import { typeStyle } from '@/src/theme/typography';
import { productPagePath } from '@/src/ui/productPage';
import {observeFind} from '@/src/analytics/findMeasurement';
import {enqueueObservation} from '@/src/analytics/client';
import type { Product } from '@/src/mocks/videos';
export default function FindDetailScreen() {
  const router = useRouter(), { tokens } = useThemeMode(), { user, loading } = useAuth();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ findId: string }>(), id = typeof params.findId === 'string' ? params.findId : '';
  const detail = useFindDetail(id), owner = user?.id ?? null;
  const visibleId=detail.data?.id;
  useFocusEffect(useCallback(()=>{if(visibleId)observeFind(owner,'find.results_opened',{findId:visibleId});},[owner,visibleId]));
  const [shopping,setShopping] = useState<{owner:string;id:string;product:Product}|null>(null);
  useEffect(() => { setShopping(null); }, [owner,id]);
  const [hold,setHold]=useState<{owner:string;id:string;refill?:string;quote?:number}|null>(null);
  useFocusEffect(useCallback(()=>{
    let mounted=true;
    if(owner&&id)void findApi.tokenStatus(id,owner).then(r=>{
      if(mounted)setHold(r.state==='held'?{owner,id,refill:r.nextRefill,quote:r.quote}:null);
    }).catch(()=>{});
    return ()=>{mounted=false;};
  },[id,owner]));
  const confirmRemoval = () => Alert.alert('Remove this capture from history?', 'Products and places in My Stash will stay saved.', [{ text: 'Cancel',style: 'cancel' }, { text: 'Remove',style: 'destructive',onPress: () => { void detail.run('remove', () => findApi.remove(id)).then(ok => { if (ok) router.replace(FIND_ROUTES.home as Href); }); } }]);
  return <View style={{ flex: 1, backgroundColor: tokens.color.canvasSoft, paddingLeft: insets.left, paddingRight: insets.right }}>
    <TopBar mode="page" title="Find" trailing={owner && visibleId === id && !detail.pending ? (
      <OverflowMenu accessibilityLabel="Find actions" items={[{
        id: 'remove', label: 'Remove from history', icon: 'trash-outline', destructive: true, onPress: confirmRemoval,
      }]} />
    ) : null} showBack onBack={() => router.canGoBack() ? router.back() : router.replace(FIND_ROUTES.home as Href)} />
    {!user && !loading ? <View style={{ padding: tokens.space.lg, gap: tokens.space.md }}><Text style={typeStyle(tokens,'body')}>Sign in to open your Find.</Text><ActionButton wrapLabel minTouchHeight={48} label="Sign in" onPress={() => router.push(FIND_ROUTES.signIn)} /></View> : hold&&hold.id===id&&hold.owner===owner ? <View style={{padding:tokens.space.lg,gap:tokens.space.md}}>
      <Text style={typeStyle(tokens,'sectionTitle')}>Saved for later</Text>
      <Text style={typeStyle(tokens,'body')}>This Find needs up to {hold.quote?.toLocaleString()} Tokens. {hold.refill?'Your next refill is '+new Date(hold.refill).toLocaleString()+'.':''}</Text>
      <ActionButton label="Retry Find" onPress={()=>{void findApi.tokenStatus(id,hold.owner,true).then(r=>{
        if(r.state==='held'){Alert.alert('More Tokens needed','Retry after your refill or a top-up.');return;}
        setHold(null);void detail.refresh();
      }).catch(()=>Alert.alert('Couldn’t retry this Find','Please try again.'));}}/>
    </View> : <FindDetailView
      data={detail.data} loading={loading || !detail.loaded} refreshing={detail.refreshing} error={detail.error} actionError={detail.actionError} pending={detail.pending}
      onDiscovery={url=>{ const target=safeFindUrl(url); if(target)void Linking.openURL(target).catch(()=>Alert.alert('Couldn’t open the link','Please try again.')); }}
      onRefresh={() => { void detail.refresh(); }} onOriginal={() => { const url = safeFindUrl(detail.data?.sourceUrl); if (url) void Linking.openURL(url).catch(() => Alert.alert('Couldn’t open the original link', 'Try again when your connection is available.')); }}
      onStash={segment => router.push(segment === 'places' ? '/stash?segment=places' : '/(tabs)/stash')}
      onProduct={productId => router.push(productPagePath(productId, { contentSourceId: detail.data?.contentSourceId ?? undefined, userImportId: id, sourceType: detail.data?.sourceType }) as Href)}
      onShop={row => { if(owner && row.openProductId) setShopping({owner,id,product:{id:row.openProductId,...(row.catalogProductId?{catalog_product_id:row.catalogProductId}:{}),name:row.title,image:row.image??'',price:''}}); }}
      onPlace={row => {
        const target=safeFindUrl(row.placeSearch?.url);
        if(!owner || !target) return;
        if(row.saved && row.membership) enqueueObservation('place.outbound_requested',
          row.placeId?'place':'place_save',row.placeId??row.membership.id,'find',{destination_kind:'search'});
        void Linking.openURL(target).catch(()=>Alert.alert('Place unavailable','Couldn’t open the search. Please try again.'));
      }}
      onRetry={kind => { void detail.run(`retry:${kind}`, () => findApi.retry(id,kind)); }}
      onMembership={(row, restore) => {
        const key = row.kind === 'finding' ? `finding:${row.id}` : row.kind === 'suggestion' ? `selected:${row.id}:${row.candidate}` : `${row.kind === 'places' ? 'place' : 'product'}:${row.id}`;
        void detail.run(key, () => row.kind === 'finding' ? findApi.saveFinding(id,row.id,restore) : row.kind === 'suggestion'
          ? restore ? findApi.restoreSavedSuggestion(id,row.id,row.candidate!,row.identity!) : findApi.removeSavedSuggestion(id,row.id,row.candidate!,row.identity!)
          : restore ? findApi.restoreResult(id,row.kind,row.id,row.identity) : findApi.removeResult(id,row.kind,row.id,row.identity));
      }}
      onSaveIntent={value => detail.run('intent', () => findApi.updateIntent(id,value))} options={[]} optionsLoaded={false}
      onDecide={(sourceId,key,action) => { void detail.run(`option:${sourceId}:${key}`, () => findApi.decideSuggestion(id,sourceId,key,action)); }}
    />}
    <FeedProductSheet video={null} product={shopping?.owner===owner && shopping.id===id?shopping.product:null} shoppingProductId={shopping?.owner===owner && shopping.id===id?shopping.product.id:undefined} visible={Boolean(owner && shopping?.owner===owner && shopping.id===id)} measurementSurface="find" onClose={()=>setShopping(null)}/>
  </View>;
}
