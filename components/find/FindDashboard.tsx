import { EmptyState } from '@/components/status/EmptyState';
import { FittedArtwork } from '@/components/status/FittedArtwork';
import { EMPTY_STATES } from '@/src/ui/emptyStates';
import { FailureState } from '@/components/status/FailureState';
import React from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { FlatList, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { ActionButton } from '@/components/ui/ActionButton';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import type { FindViewFilter } from '@/src/ui/find';
import type { FindItem, FindSourceFilter } from '@/src/services/findClient';
import type { FindHistoryState } from '@/src/state/findHistoryController';
import { Ionicons } from '@expo/vector-icons';
import { FindActivity } from './FindActivity';
import { FindFilterBar, type HistoryFilter } from './FindFilterBar';
export type FindDashboardProps = {
  state: FindHistoryState & { scrollOffset?: number; trackViewport?(y: number | null, ids?: string[]): void }; historyPage:boolean; activity:FindItem[]; activityOwner:string|null; activityLoading:boolean; activityError:string|null; retryState:{id:string;busy:boolean;error:string|null}|null; onRetryActivity(id:string,kind:'extraction'|'saving'):void;
  signedIn: boolean; authLoading?: boolean; onFilter(filter: FindViewFilter): void; onSource(source: FindSourceFilter):void;
  onOpen(id: string): void; onShowActions(): void; onHistory():void; onStash():void; onSignIn(): void; onRefresh(): void; onLoadMore(): void; onExplore?: () => void;
};
export function FindDashboard({ state,historyPage,activity,activityOwner,retryState,activityLoading,activityError,onRetryActivity,signedIn,authLoading,onFilter,onSource,onOpen,onShowActions,onHistory,onStash,onSignIn,onRefresh,onLoadMore,onExplore }: FindDashboardProps) {
  const { tokens } = useThemeMode();
  const trackViewport = historyPage ? state.trackViewport : undefined;
  const scope = [activityOwner, state.filter, state.source].join('/');
  const restored = React.useRef('');
  const listRef = React.useRef<FlatList<FindItem>>(null);
  const onVisible = React.useCallback(({ viewableItems }: {viewableItems: {item: FindItem}[]}) => {
    trackViewport?.(null, viewableItems.map(token => token.item.id));
  }, [trackViewport]);
  const [sourcesOpen,setSourcesOpen] = React.useState(false);
  const [guestHeight, setGuestHeight] = React.useState(0);
  const compactGuest = !signedIn && !authLoading && guestHeight > 0 && guestHeight < 400;
  const source=state.source;
  const loading=Boolean(authLoading || (signedIn && (!state.loaded || activityLoading)));
  const items=historyPage ? state.items : activity;
  const filters:HistoryFilter<FindViewFilter>[]=[{id:'all',label:'All',icon:'layers-outline',count:state.counts?.all??null},{id:'processing',label:'Processing',icon:'hourglass-outline',count:state.counts?.processing??null},{id:'completed',label:'Completed',icon:'checkmark-circle-outline',count:state.counts?.completed??null},
    {id:'attention',label:'Review',icon:'alert-circle-outline',count:state.counts?.attention??null}];
  const sources: {id:FindSourceFilter;label:string}[]=[{id:'all',label:'All'},{id:'image',label:'Images'},{id:'youtube',label:'YouTube'},{id:'instagram',label:'Instagram'},{id:'web',label:'Web'}];
  const header=<View style={{gap:compactGuest ? tokens.space.xxs : tokens.space.md}}>
    {!historyPage && <Pressable accessibilityRole="button" accessibilityLabel="Find it. Stash it."
      accessibilityHint="Shows the paste link, gallery and camera options" onPress={onShowActions}>
      <LinearGradient colors={['#271B3E', '#35234F', '#432E65']}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.9 }} style={[banner.card, compactGuest && banner.compactCard]}>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={banner.light}>
          <Svg width={270} height={270} viewBox="0 0 270 270">
            <Defs>
              <RadialGradient id="violetLight" cx="50%" cy="50%" rx="50%" ry="50%">
                <Stop offset="0" stopColor="#A675EF" stopOpacity={0.47} />
                <Stop offset="0.5" stopColor="#8D58CA" stopOpacity={0.29} />
                <Stop offset="1" stopColor="#7548B7" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx={135} cy={135} r={128} fill="url(#violetLight)" />
            <Circle cx={135} cy={144} r={116} stroke="#AC81E1" strokeOpacity={0.08} strokeWidth={13} fill="none" />
            <Circle cx={135} cy={144} r={103} stroke="#AC81E1" strokeOpacity={0.15} strokeWidth={13} fill="none" />
            <Circle cx={135} cy={144} r={90} stroke="#B68BEF" strokeOpacity={0.23} strokeWidth={13} fill="none" />
            <Circle cx={135} cy={144} r={77} stroke="#BD99F2" strokeOpacity={0.34} strokeWidth={13} fill="none" />
          </Svg>
        </View>
        <View style={banner.copy}>
          <Text style={[typeStyle(tokens, 'emptyTitle'), banner.title, compactGuest && banner.compactTitle]}>Find it. Stash it.</Text>
          {!compactGuest && <Text style={[typeStyle(tokens, 'body'), banner.body]}>
            Share a link or add a photo. Finds are saved automatically to your Stash.
          </Text>}
        </View>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[banner.art, compactGuest && {height: 36}]}>
          <Image accessible={false} source={require('./find-source-marks.png')} resizeMode="contain" style={banner.marks} />
          <Svg width={24} height={24} viewBox="0 0 24 24">
            <Path d="M10 4.5 Q11.4 11 17 12.5 Q11.4 14 10 20.5 Q8.6 14 3 12.5 Q8.6 11 10 4.5Z"
              fill="none" stroke="#FAEEFF" strokeWidth={1.6} strokeLinejoin="round" />
            <Path d="M18.5 1.5 Q19 5 22.5 5.8 Q19 6.5 18.5 10 Q17.8 6.5 14.5 5.8 Q17.8 5 18.5 1.5Z" fill="#EFDDFF" />
          </Svg>
        </View>
      </LinearGradient>
    </Pressable>}
    {!historyPage && <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:tokens.space.sm}}>
      <Text accessibilityRole="header" style={[typeStyle(tokens,'sectionTitle'),{flexShrink:1}]}>Your Activity</Text>
      <Pressable onPress={onHistory} accessibilityRole="button" accessibilityLabel="Find history"
        style={{minHeight:44,flexDirection:'row',alignItems:'center',gap:tokens.space.xxs}}>
        <Text style={typeStyle(tokens,'link')}>Find history</Text>
        <Ionicons name="chevron-forward-outline" size={16} color={tokens.color.primary}/>
      </Pressable>
    </View>}
    {historyPage && <View style={{gap:tokens.space.xs}}>
      <View
        style={{flexDirection:'row',alignItems:'center',gap:tokens.space.sm,minHeight:48,paddingHorizontal:tokens.space.sm,
          borderRadius:tokens.radius.lg,borderWidth:tokens.stroke.thin,borderColor:tokens.color.border,backgroundColor:tokens.color.canvas}}>
        <Ionicons name="search-outline" size={18} color={tokens.color.textMuted}/>
        <Text accessibilityState={{disabled:true}} style={[typeStyle(tokens,'bodyMuted'),{flex:1}]}>Search Find history</Text>
      </View>
      <FindFilterBar accessibilityLabel="Filter Finds" filters={filters} selected={state.filter} onSelect={onFilter}
        sourcesOpen={sourcesOpen} sourceActive={source!=='all'} onToggleSources={()=>setSourcesOpen(open=>!open)}/>
      {sourcesOpen && <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel="Filter finds by source" contentContainerStyle={{gap:tokens.space.xs}}>{sources.map(option=><Pressable key={option.id} accessibilityRole="button" accessibilityState={{selected:source===option.id}} accessibilityLabel={option.label} onPress={()=>onSource(option.id)} style={{minHeight:44,justifyContent:'center'}}><View style={{paddingHorizontal:tokens.space.sm,paddingVertical:tokens.space.xxs,borderRadius:tokens.radius.pill,borderWidth:tokens.stroke.thin,borderColor:tokens.color.border,backgroundColor:source===option.id?tokens.color.primarySurface:tokens.color.surface}}><Text style={[typeStyle(tokens,'tileMeta'),{color:source===option.id?tokens.color.onPrimarySurface:tokens.color.text}]}>{option.label}</Text></View></Pressable>)}</ScrollView>}
      <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}>
        <Text style={typeStyle(tokens,'tileTitle')}>{state.counts ? `${state.counts[state.filter]} ${state.counts[state.filter]===1?'Find':'Finds'}` : 'Finds'}</Text>
        <Text style={typeStyle(tokens,'tileMeta')}>Newest first</Text>
      </View>
    </View>}
    {(state.error||activityError)&&signedIn?<FailureState error={state.error||activityError!} variant="inline" onRetry={onRefresh}/>:null}
    {loading?<View accessibilityLabel="Loading your Finds" style={{gap:tokens.space.md}}>{[1,2,3].map(key=><SkeletonBlock key={key} height={100} radius={tokens.radius.xxl}/>)}</View>:signedIn?<>
      {!items.length && !state.error && !activityError ? <EmptyState icon="sparkles-outline"
        title={source !== 'all' ? 'No finds from this source' : !state.counts?.all ? 'Your next find starts here' : 'No finds in this view'}
        body={source !== 'all' || state.counts?.all ? 'Try another filter to see more finds.' : 'Paste a link or add a photo to find products and places.'} /> : null}
    </>:null}
  </View>;
  if (!signedIn && !loading) {
    const guest = EMPTY_STATES.find;
    return <View onLayout={({nativeEvent: {layout}}) => setGuestHeight(layout.height)}
      style={{flex: 1, paddingHorizontal: tokens.space.md, paddingTop: tokens.space.xs}}>
      {header}
      <EmptyState fill compact title={guest.title} body={guest.body} action={guest.action} onAction={onSignIn}
        secondaryAction={guest.secondaryAction} onSecondaryAction={onExplore}
        artwork={<FittedArtwork source={guest.artwork} bounds={guest.artworkBounds} />} />
    </View>;
  }
  return <FlatList key={scope} ref={listRef} onViewableItemsChanged={onVisible}
    onContentSizeChange={() => {
      if (!state.loaded || restored.current === scope) return;
      restored.current = scope;
      if (state.scrollOffset) listRef.current?.scrollToOffset({offset: state.scrollOffset, animated: false});
    }}
    onScroll={event => { if (restored.current === scope) trackViewport?.(event.nativeEvent.contentOffset.y); }}
    scrollEventThrottle={32} style={{flex:1}} data={signedIn?items:[]} keyExtractor={item=>item.id} ListHeaderComponent={header} contentContainerStyle={{flexGrow:1,justifyContent:!signedIn&&!loading?'center':undefined,paddingHorizontal:tokens.space.md,paddingTop:tokens.space.xs,paddingBottom:tokens.space.xl,gap:tokens.space.sm}} refreshing={state.refreshing} onRefresh={onRefresh} onEndReached={()=>{if(historyPage&&state.cursor&&!state.moreError&&!state.loadingMore)onLoadMore();}} onEndReachedThreshold={0.35}
    ListFooterComponent={!historyPage?(signedIn && <Pressable accessibilityRole="link" onPress={onStash}
      accessibilityLabel="See saved finds in My Stash" style={{minHeight:44,alignSelf:'flex-start',flexDirection:'row',
        alignItems:'center',gap:tokens.space.xs,paddingHorizontal:tokens.space.xs}}>
      <Ionicons name="checkmark-outline" size={16} color={tokens.color.success}/>
      <Text style={[typeStyle(tokens,'caption'),{color:tokens.color.success,flexShrink:1}]}>See saved finds in <Text style={{fontFamily:tokens.fontFamily.semibold}}>My Stash</Text></Text>
      <Ionicons name="chevron-forward-outline" size={14} color={tokens.color.success}/>
    </Pressable> || null):state.moreError?<FailureState error={state.moreError} variant="inline" onRetry={onLoadMore}/>:state.loadingMore?<SkeletonBlock height={80} radius={tokens.radius.xxl}/>:state.cursor&&signedIn?<ActionButton wrapLabel minTouchHeight={48} label="Load more Finds" variant="quiet" onPress={onLoadMore}/>:null}
    renderItem={({item})=><FindActivity item={item} owner={activityOwner} historyRow={historyPage}
      onOpen={()=>onOpen(item.id)} onRetry={kind=>onRetryActivity(item.id,kind)}
      busy={Boolean(retryState?.busy)} error={retryState?.id===item.id?retryState.error:null}/>}/>;
}

const banner = StyleSheet.create({
  card: { minHeight: 112, borderRadius: 21, overflow: 'hidden', flexDirection: 'row',
    alignItems: 'center', paddingHorizontal: 18, paddingVertical: 18, gap: 10 },
  compactCard: {minHeight: 44, paddingVertical: 4},
  compactTitle: {fontSize: 18, lineHeight: 24},
  light: { position: 'absolute', width: 270, height: 270, right: -87, top: -111 },
  copy: { flex: 1, minWidth: 0, gap: 5 },
  title: { color: '#FFFFFF', fontSize: 27, lineHeight: 33, letterSpacing: -0.8 },
  body: { color: '#E6DAEF', fontSize: 13, lineHeight: 18 },
  art: { width: 66, height: 60, alignItems: 'center', justifyContent: 'center' },
  marks: { position: 'absolute', width: 66, height: 60 },
});
