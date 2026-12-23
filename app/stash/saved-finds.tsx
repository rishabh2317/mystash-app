import { SkeletonGrid } from '@/components/status/SkeletonStack';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { tileWidthFor } from '@/src/theme/responsive';
import React,{useRef,useState} from 'react';
import {ActivityIndicator,FlatList,View,useWindowDimensions,type ViewToken} from 'react-native';
import {useRouter,type Href} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {TopBar} from '@/components/chrome/TopBar';
import {StashSourceCard} from '@/components/commerce/StashSourceCard';
import {StashFilterBar} from '@/components/commerce/StashFilterBar';
import {FailureState} from '@/components/status/FailureState';
import {EmptyState} from '@/components/status/EmptyState';
import {useThemeMode} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {useFindHistory} from '@/src/hooks/useFindHistory';
import type {FindSourceFilter} from '@/src/services/findClient';
import type {StashFilterOption} from '@/src/ui/stashFilters';
import {savedFindSource} from '@/src/ui/savedFindSource';

const sources = [
  {key:null,label:'All',icon:'grid-outline'},
  {key:'youtube',label:'YouTube Shorts',icon:'logo-youtube'},
  {key:'instagram',label:'Reels',icon:'logo-instagram'},
  {key:'image',label:'Images',icon:'image-outline'},
  {key:'web',label:'Web links',icon:'link-outline'},
] as const satisfies readonly StashFilterOption[];

export default function SavedFindsScreen(){
  const {user}=useAuth();
  return <SavedFindsGrid key={user?.id ?? 'guest'}/>;
}

function SavedFindsGrid(){
  const router=useRouter(), {tokens:t}=useThemeMode();
  const {width,fontScale}=useWindowDimensions(), insets=useSafeAreaInsets();
  const [source,setSource]=useState<FindSourceFilter>('all');
  const history=useFindHistory('saved',{source,supplemental:true});
  const viewport=useRef(history.trackViewport);
  viewport.current=history.trackViewport;
  const onVisible=useRef(({viewableItems}:{viewableItems:ViewToken[]})=>{
    viewport.current(null,viewableItems.map(token=>token.item.id));
  }).current;
  const available=width-insets.left-insets.right-2*t.space.screenGutter;
  const columns=Math.max(1,Math.min(5,Math.floor((available+t.space.gridGap)/(96*Math.max(1,fontScale)+t.space.gridGap))));
  const tileWidth=tileWidthFor(available,columns,t.space.gridGap);
  return <View style={{flex:1,backgroundColor:t.color.canvasSoft,paddingLeft:insets.left,paddingRight:insets.right}}>
    <TopBar mode="page" title="Saved from your Finds" showBack onBack={()=>router.canGoBack()?router.back():router.replace('/(tabs)/stash')}/>
    <View style={{paddingHorizontal:t.space.sm}}>
      <StashFilterBar accessibilityLabel="Filter saved Finds by source" options={sources} selected={source==='all'?null:source}
        onSelect={key=>setSource(sources.find(option=>option.key===key)?.key ?? 'all')}/>
    </View>
    <FlatList key={columns+source} data={history.items} numColumns={columns} keyExtractor={item=>item.id}
      contentContainerStyle={{padding:t.space.screenGutter,paddingBottom:t.space.lg+insets.bottom,gap:t.space.gridGap}}
      columnWrapperStyle={columns>1?{gap:t.space.gridGap}:undefined} scrollEventThrottle={32}
      onViewableItemsChanged={onVisible} onScroll={e=>history.trackViewport(e.nativeEvent.contentOffset.y)}
      renderItem={({item})=><StashSourceCard source={savedFindSource(item)} width={tileWidth} onPress={()=>router.push(`/stash/source/${item.id}` as Href)}/>}
      onEndReached={()=>{if(!history.moreError)void history.loadMore()}} onEndReachedThreshold={0.4}
      refreshing={history.refreshing} onRefresh={()=>void history.refresh()}
      ListHeaderComponent={history.error?<FailureState variant="inline" error={history.error} onRetry={()=>void history.refresh()}/>:null}
      ListEmptyComponent={history.error?null:!history.loaded?<View accessible accessibilityState={{busy:true}} accessibilityLabel="Loading saved Finds">
          <SkeletonGrid columns={columns} gap={t.space.gridGap}>
            {Array.from({length:columns*2},(_,i)=><View key={i} style={{gap:t.space.xs}}>
              <SkeletonBlock height={tileWidth} radius={t.radius.md}/>
              <SkeletonBlock height={t.lineHeight.caption} width="80%"/>
              <SkeletonBlock height={t.lineHeight.micro} width="45%"/>
            </View>)}
          </SkeletonGrid>
        </View>:
        <EmptyState icon="albums-outline" title="No saved Finds" body={source==='all'?'Finds with saved products or places will appear here.':'There are no saved Finds from this source.'}/>}
      ListFooterComponent={history.moreError?<FailureState variant="inline" error={history.moreError} onRetry={()=>void history.loadMore()}/>:
        history.loadingMore?<ActivityIndicator accessibilityLabel="Loading more saved Finds" color={t.color.primary}/>:null}/>
  </View>;
}
