import { EmptyState } from '@/components/status/EmptyState';
import { IllustratedEmptyState } from '@/components/status/IllustratedEmptyState';
import { EMPTY_STATES } from '@/src/ui/emptyStates';
import { FailureState } from '@/components/status/FailureState';
import React from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { FlatList, Image, Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { ActionButton } from '@/components/ui/ActionButton';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeMode } from '@/contexts/ThemeContext';
import { FIND_ACTION_INK } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { FindViewFilter } from '@/src/ui/find';
import type { FindItem, FindSourceFilter } from '@/src/services/findClient';
import type { FindHistoryState } from '@/src/state/findHistoryController';
import { FindCard } from './FindCard';
import { FindActivity } from './FindActivity';
import { FindFilterBar, type FindFilter } from './FindFilterBar';
const introGlass = {
  titanium: {
    colors: ['rgba(199,173,229,0.38)', 'rgba(241,235,249,0.72)', 'rgba(255,255,255,0.9)'],
    edge: 'rgba(110,78,136,0.22)',
  },
  nebula: {
    colors: ['rgba(65,46,73,0.86)', 'rgba(33,26,41,0.79)', 'rgba(22,19,29,0.76)'],
    edge: 'rgba(176,150,189,0.42)',
  },
} as const;

export type FindDashboardProps = {
  state: FindHistoryState & { scrollOffset?: number; trackViewport?(y: number | null, ids?: string[]): void }; activity:FindItem|null; activityOwner:string|null; activityBusy:boolean; activityError:string|null; onRetryActivity(kind:'extraction'|'saving'):void;
  signedIn: boolean; authLoading?: boolean; onFilter(filter: FindViewFilter): void; onSource(source: FindSourceFilter):void;
  onOpen(id: string): void; onHighlightActions(): void; onSignIn(): void; onRefresh(): void; onLoadMore(): void; onExplore?: () => void;
};
export function FindDashboard({ state,activity,activityOwner,activityBusy,activityError,onRetryActivity,signedIn,authLoading,onFilter,onSource,onOpen,onHighlightActions,onSignIn,onRefresh,onLoadMore,onExplore }: FindDashboardProps) {
  const { tokens } = useThemeMode();
  const latestState = React.useRef(state);
  latestState.current = state;
  const scope = [activityOwner, state.filter, state.source].join('/');
  const restored = React.useRef('');
  const listRef = React.useRef<FlatList<FindItem>>(null);
  const onVisible = React.useRef(({ viewableItems }: {viewableItems: {item: FindItem}[]}) => {
    latestState.current.trackViewport?.(null, viewableItems.map(token => token.item.id));
  }).current;
  const glass = introGlass[tokens.mode];
  const source=state.source;
  const loading=Boolean(authLoading || (signedIn && !state.loaded));
  const items=state.items;
  const filters:FindFilter[]=[{id:'processing',label:'Processing',icon:'ellipse-outline',count:state.counts?.processing??null},{id:'completed',label:'Completed',icon:'layers-outline',count:state.counts?.completed??null},
    {id:'attention',label:'Needs Attention',icon:'alert-circle-outline',count:state.counts?.attention??null}];
  const sources: {id:FindSourceFilter;label:string}[]=[{id:'all',label:'All'},{id:'image',label:'Images'},{id:'youtube',label:'YouTube'},{id:'instagram',label:'Instagram'},{id:'web',label:'Web'}];
  const header=<View style={{gap:tokens.space.md}}>
    <Pressable accessibilityRole="button" accessibilityLabel="Share a video link or add a photo"
      accessibilityHint="Highlights the capture options at the bottom of the screen" onPress={onHighlightActions}>
      <LinearGradient colors={glass.colors} locations={[0, 0.33, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm,
          paddingHorizontal: tokens.space.sm, paddingVertical: tokens.space.sm,
          borderRadius: tokens.radius.lg, borderWidth: tokens.stroke.thin, borderColor: glass.edge }}>
        <Image accessible={false} source={require('./find-intro-spark.png')} resizeMode="contain"
          style={{ width: 18, height: 18, tintColor: FIND_ACTION_INK[tokens.mode] }} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={typeStyle(tokens, 'tileTitle')}>
            Share a video link or add a photo.
          </Text>
          <Text style={[typeStyle(tokens, 'tileMeta'), { color: FIND_ACTION_INK[tokens.mode] }]}>
            Find automatically saves products and places to your Stash.
          </Text>
        </View>
        <View style={{ paddingLeft: tokens.space.sm, borderLeftWidth: tokens.stroke.thin, borderColor: glass.edge }}>
          <Image accessible accessibilityLabel="YouTube Shorts, Instagram Reels, TikTok and Google"
            source={require('./find-source-marks.png')} resizeMode="contain" style={{ width: 36, height: 33 }} />
        </View>
      </LinearGradient>
    </Pressable>
    {signedIn&&activity?<View style={{gap:tokens.space.sm}}><Text accessibilityRole="header" style={typeStyle(tokens,'sectionTitle')}>Your Activity</Text><FindActivity key={`${activityOwner}:${activity.id}`} owner={activityOwner} item={activity} onOpen={()=>onOpen(activity.id)} onRetry={onRetryActivity} busy={activityBusy} error={activityError}/></View>:null}
    {signedIn?<View style={{gap:tokens.space.xs}}><View style={{flexDirection:'row',alignItems:'center'}}><Text accessibilityRole="header" style={[typeStyle(tokens,'sectionTitle'),{flex:1}]}>All Finds</Text>{state.filter!=='all'?<Pressable accessibilityRole="button" onPress={()=>onFilter('all')} style={{minHeight:44,justifyContent:'center'}}><Text style={typeStyle(tokens,'link')}>All captures</Text></Pressable>:null}</View>
      <FindFilterBar filters={filters} selected={state.filter} onSelect={onFilter}/>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel="Filter finds by source" contentContainerStyle={{gap:tokens.space.xs}}>{sources.map(option=><Pressable key={option.id} accessibilityRole="button" accessibilityState={{selected:source===option.id}} accessibilityLabel={option.label} onPress={()=>onSource(option.id)} style={{minHeight:44,justifyContent:'center'}}><View style={{paddingHorizontal:tokens.space.sm,paddingVertical:tokens.space.xxs,borderRadius:tokens.radius.pill,borderWidth:tokens.stroke.thin,borderColor:tokens.color.border,backgroundColor:source===option.id?tokens.color.primarySurface:tokens.color.surface}}><Text style={[typeStyle(tokens,'tileMeta'),{color:source===option.id?tokens.color.onPrimarySurface:tokens.color.text}]}>{option.label}</Text></View></Pressable>)}</ScrollView>
    </View>:null}
    {state.error&&signedIn?<FailureState error={state.error} variant="inline" onRetry={onRefresh}/>:null}
    {loading?<View accessibilityLabel="Loading your Finds" style={{gap:tokens.space.md}}>{[1,2,3].map(key=><SkeletonBlock key={key} height={100} radius={tokens.radius.xxl}/>)}</View>:!signedIn?<IllustratedEmptyState {...EMPTY_STATES.find} onAction={onSignIn} onSecondaryAction={onExplore}/>:<>
      {!items.length && !state.error ? <EmptyState icon="sparkles-outline"
        title={source !== 'all' ? 'No finds from this source' : !state.counts?.all ? 'Your next find starts here' : 'No finds in this view'}
        body={source !== 'all' || state.counts?.all ? 'Try another filter to see more finds.' : 'Paste a link or add a photo to find products and places.'} /> : null}
    </>}
  </View>;
  return <FlatList key={scope} ref={listRef} onViewableItemsChanged={onVisible}
    onContentSizeChange={() => {
      if (!state.loaded || restored.current === scope) return;
      restored.current = scope;
      if (state.scrollOffset) listRef.current?.scrollToOffset({offset: state.scrollOffset, animated: false});
    }}
    onScroll={event => { if (restored.current === scope) state.trackViewport?.(event.nativeEvent.contentOffset.y); }}
    scrollEventThrottle={32} style={{flex:1}} data={signedIn&&!loading?items:[]} keyExtractor={item=>item.id} ListHeaderComponent={header} contentContainerStyle={{flexGrow:1,justifyContent:!signedIn&&!loading?'center':undefined,paddingHorizontal:tokens.space.md,paddingTop:tokens.space.xs,paddingBottom:tokens.space.xl,gap:tokens.space.sm}} refreshing={state.refreshing} onRefresh={onRefresh} onEndReached={()=>{if(state.cursor&&!state.moreError&&!state.loadingMore)onLoadMore();}} onEndReachedThreshold={0.35}
    ListFooterComponent={state.moreError?<FailureState error={state.moreError} variant="inline" onRetry={onLoadMore}/>:state.loadingMore?<SkeletonBlock height={80} radius={tokens.radius.xxl}/>:state.cursor&&signedIn?<ActionButton wrapLabel minTouchHeight={48} label="Load more Finds" variant="quiet" onPress={onLoadMore}/>:null}
    renderItem={({item})=><FindCard item={item} onPress={()=>onOpen(item.id)}/>}/>;
}
