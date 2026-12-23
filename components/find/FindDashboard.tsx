import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import { SPACING } from '@/src/theme/spacing';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import { EmptyState } from '@/components/status/EmptyState';
import { SignedOutLanding } from '@/components/status/SignedOutLanding';
import { EMPTY_STATES } from '@/src/ui/emptyStates';
import { FailureState } from '@/components/status/FailureState';
import React from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { FindPrism } from './FindPrism';
import Svg, { Path } from 'react-native-svg';
import { FlatList, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { ActionButton } from '@/components/ui/ActionButton';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeMode } from '@/contexts/ThemeContext';
import { HeaderGlow } from '@/components/chrome/HeaderGlow';
import { FIND_HEADER, FIND_PRISM } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { FindViewFilter } from '@/src/ui/find';
import type { FindItem, FindSourceFilter } from '@/src/services/findClient';
import type { FindHistoryState } from '@/src/state/findHistoryController';
import { Ionicons } from '@expo/vector-icons';
import { FindBannerOrbit } from './FindBannerOrbit';
import { FindActivity } from './FindActivity';
import { FindFilterBar, type HistoryFilter } from './FindFilterBar';
export type FindDashboardProps = {
  state: FindHistoryState & { scrollOffset?: number; trackViewport?(y: number | null, ids?: string[]): void }; historyPage:boolean; activity:FindItem[]; activityOwner:string|null; activityLoading:boolean; activityError:string|null; retryState:{id:string;busy:boolean;error:string|null}|null; onRetryActivity(id:string,kind:'extraction'|'saving'):void;
  signedIn: boolean; authLoading?: boolean; onFilter(filter: FindViewFilter): void; onSource(source: FindSourceFilter):void;
  onOpen(id: string): void; onShowActions(): void; onHistory():void; onStash():void; onSignIn(): void; onRefresh(): void; onLoadMore(): void; onExplore?: () => void;
};
function FindSeparator() {
  return <View style={{height: SPACING.listGap}} />;
}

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
  const viewport = useWindowDimensions();
  const { width } = viewport;
  const { compact, stack } = responsiveLayout(viewport);
  const smallOrbit = compactGuest || stack;
  const orbitWidth = smallOrbit ? 48 : compact ? 72 : Math.min(108, Math.max(80, width * 0.26));
  const orbitRadius = smallOrbit ? 14 : Math.round(orbitWidth * 0.32);
  const source=state.source;
  const items=historyPage ? state.items : activity;
  const loading=Boolean(authLoading || (signedIn && !state.error && !activityError && (!state.loaded || (activityLoading && !items.length))));
  const filters:HistoryFilter<FindViewFilter>[]=[{id:'all',label:'All',icon:'layers-outline',count:state.counts?.all??null},{id:'processing',label:'Processing',icon:'hourglass-outline',count:state.counts?.processing??null},{id:'completed',label:'Completed',icon:'checkmark-circle-outline',count:state.counts?.completed??null},
    {id:'attention',label:'Review',icon:'alert-circle-outline',count:state.counts?.attention??null}];
  const sources: {id:FindSourceFilter;label:string}[]=[{id:'all',label:'All'},{id:'image',label:'Images'},{id:'youtube',label:'YouTube'},{id:'instagram',label:'Instagram'},{id:'web',label:'Web'}];
  const header=<View style={{gap:compactGuest ? tokens.space.xxs : tokens.space.headingGap}}>
    {!historyPage && <Pressable accessibilityRole="button" accessibilityLabel="Find it. Stash it."
      accessibilityHint="Shows the paste link, gallery and camera options" onPress={onShowActions} style={{marginHorizontal:-tokens.space.screenGutter}}>
      <LinearGradient colors={FIND_PRISM[tokens.mode].base} start={{x:0,y:0}} end={{x:1,y:0}}
        style={{overflow:'hidden', flexDirection:'row', alignItems:'center',
          borderBottomLeftRadius:tokens.radius.header, borderBottomRightRadius:tokens.radius.header,
          paddingLeft:tokens.space.screenGutter, paddingRight:tokens.space.sm,
          paddingBottom:compactGuest ? tokens.space.xxs : tokens.space.sm, gap:tokens.space.xs}}>
        <HeaderGlow slice="banner" />
        <View style={{flex:1, minWidth:0, zIndex:1, gap:tokens.space.xs}}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[typeStyle(tokens,'emptyTitle'),
            {color:FIND_HEADER.accent, fontFamily:tokens.fontFamily.semibold,
              lineHeight:tokens.lineHeight.headline+tokens.space.xxs}]}>Stash it.</Text>
          <Text textBreakStrategy="simple" style={[typeStyle(tokens, 'caption'), {color:FIND_HEADER.muted}]}>
            Share a video link or add a photo. Products and places are saved automatically to your Stash.
          </Text>
        </View>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{width:orbitWidth,height:smallOrbit ? 44 : Math.max(76, orbitRadius * 2 + 26),alignItems:'center',justifyContent:'center'}}>
          <FindPrism size={orbitWidth} />
          <FindBannerOrbit compact={smallOrbit} radius={orbitRadius} />
          <Svg width={smallOrbit ? 15 : 24} height={smallOrbit ? 15 : 24} viewBox="0 0 24 24">
            <Path d="M10 4.5 Q11.4 11 17 12.5 Q11.4 14 10 20.5 Q8.6 14 3 12.5 Q8.6 11 10 4.5Z"
              fill="none" stroke={FIND_HEADER.text} strokeWidth={1.6} strokeLinejoin="round" />
            <Path d="M18.5 1.5 Q19 5 22.5 5.8 Q19 6.5 18.5 10 Q17.8 6.5 14.5 5.8 Q17.8 5 18.5 1.5Z" fill={FIND_HEADER.muted} />
          </Svg>
        </View>
      </LinearGradient>
    </Pressable>}
    {!historyPage && <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',columnGap:tokens.space.sm}}>
      <Text accessibilityRole="header" style={[typeStyle(tokens,'sectionTitle'),{flexShrink:1}]}>Your activity</Text>
      <Pressable onPress={onHistory} accessibilityRole="button" accessibilityLabel="Find history"
        style={{minHeight: MIN_TOUCH_TARGET,flexDirection:'row',alignItems:'center',gap:tokens.space.xxs}}>
        <Text style={typeStyle(tokens,'link')}>Find history</Text>
        <Ionicons name="chevron-forward-outline" size={ICON.chevron} color={tokens.color.primary}/>
      </Pressable>
    </View>}
    {historyPage && <View style={{gap:tokens.space.xs}}>
      <FindFilterBar accessibilityLabel="Filter Finds" filters={filters} selected={state.filter} onSelect={onFilter}
        sourcesOpen={sourcesOpen} sourceActive={source!=='all'} onToggleSources={()=>setSourcesOpen(open=>!open)}/>
      {sourcesOpen && <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel="Filter finds by source" contentContainerStyle={{gap:tokens.space.xs}}>{sources.map(option=><Pressable key={option.id} accessibilityRole="button" accessibilityState={{selected:source===option.id}} accessibilityLabel={option.label} onPress={()=>onSource(option.id)} style={{minHeight: MIN_TOUCH_TARGET,justifyContent:'center'}}><View style={{paddingHorizontal:tokens.space.sm,paddingVertical:tokens.space.xxs,borderRadius:tokens.radius.pill,borderWidth:tokens.stroke.thin,borderColor:tokens.color.border,backgroundColor:source===option.id?tokens.color.primarySurface:tokens.color.surface}}><Text style={[typeStyle(tokens,'tileMeta'),{color:source===option.id?tokens.color.onPrimarySurface:tokens.color.text}]}>{option.label}</Text></View></Pressable>)}</ScrollView>}
      <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',alignItems:'center'}}>
        <Text style={typeStyle(tokens,'tileTitle')}>{state.counts ? `${state.counts[state.filter]} ${state.counts[state.filter]===1?'Find':'Finds'}` : 'Finds'}</Text>
        <Text style={typeStyle(tokens,'tileMeta')}>Newest first</Text>
      </View>
    </View>}
    {(state.error||activityError)&&signedIn?<FailureState error={state.error||activityError!} variant="inline" onRetry={onRefresh}/>:null}
    {loading?<View accessible accessibilityState={{busy:true}} accessibilityLabel="Loading your Finds" style={{gap:tokens.space.listGap}}>{[1,2,3].map(key=><SkeletonBlock key={key} height={100} radius={tokens.radius.card}/>)}</View>:signedIn?<>
      {!items.length && !state.error && !activityError ? <EmptyState icon="sparkles-outline"
        title={source !== 'all' ? 'No finds from this source' : !state.counts?.all ? 'Your next find starts here' : 'No finds in this view'}
        body={source !== 'all' || state.counts?.all ? 'Try another filter to see more finds.' : 'Paste a link or add a photo to find products and places.'} /> : null}
    </>:null}
  </View>;
  if (!signedIn && !loading) {
    const guest = EMPTY_STATES.find;
    return <View onLayout={({nativeEvent: {layout}}) => setGuestHeight(layout.height)}
      style={{flex: 1}}>
      <SignedOutLanding title={guest.title} body={guest.body} source={guest.artwork} bounds={guest.artworkBounds}
        onSignIn={onSignIn} secondary={onExplore && {label: guest.secondaryAction, onPress: onExplore}}
        header={<View style={{paddingHorizontal: tokens.space.screenGutter, paddingTop: historyPage ? tokens.space.xs : 0}}>{header}</View>} />
    </View>;
  }
  return <FlatList key={scope} ref={listRef} onViewableItemsChanged={onVisible}
    onContentSizeChange={() => {
      if (!state.loaded || restored.current === scope) return;
      restored.current = scope;
      if (state.scrollOffset) listRef.current?.scrollToOffset({offset: state.scrollOffset, animated: false});
    }}
    onScroll={event => { if (restored.current === scope) trackViewport?.(event.nativeEvent.contentOffset.y); }}
    scrollEventThrottle={32} style={{flex:1}} data={signedIn?items:[]} keyExtractor={item=>item.id} ListHeaderComponent={header}
    ListHeaderComponentStyle={{paddingBottom: historyPage ? tokens.space.headingGap : tokens.space.actionHeadingGap}}
    ItemSeparatorComponent={FindSeparator}
    ListFooterComponentStyle={{paddingTop: tokens.space.listGap}}
    contentContainerStyle={{flexGrow:1,justifyContent:!signedIn&&!loading?'center':undefined,paddingHorizontal:tokens.space.screenGutter,paddingTop:historyPage ? tokens.space.xs : 0,paddingBottom:tokens.space.sm}} refreshing={state.refreshing} onRefresh={onRefresh} onEndReached={()=>{if(historyPage&&state.cursor&&!state.moreError&&!state.loadingMore)onLoadMore();}} onEndReachedThreshold={0.35}
    ListFooterComponent={!historyPage?(signedIn && items.length > 0 && <Pressable accessibilityRole="link" onPress={onStash}
      accessibilityLabel="See saved finds in My Stash" style={{minHeight: MIN_TOUCH_TARGET,alignSelf:'flex-start',flexDirection:'row',
        alignItems:'center',gap:tokens.space.xs,paddingHorizontal:tokens.space.xs}}>
      <Ionicons name="checkmark-outline" size={ICON.compact} color={tokens.color.success}/>
      <Text style={[typeStyle(tokens,'caption'),{color:tokens.color.successText,flexShrink:1}]}>See saved finds in <Text style={{fontFamily:tokens.fontFamily.semibold}}>My Stash</Text></Text>
      <Ionicons name="chevron-forward-outline" size={ICON.chevron} color={tokens.color.success}/>
    </Pressable> || null):state.moreError?<FailureState error={state.moreError} variant="inline" onRetry={onLoadMore}/>:state.loadingMore?<SkeletonBlock height={80} radius={tokens.radius.card}/>:state.cursor&&signedIn?<ActionButton wrapLabel minTouchHeight={48} label="Load more Finds" variant="quiet" onPress={onLoadMore}/>:null}
    renderItem={({item})=><FindActivity item={item} owner={activityOwner} historyRow={historyPage}
      onOpen={()=>onOpen(item.id)} onRetry={kind=>onRetryActivity(item.id,kind)}
      busy={Boolean(retryState?.busy)} error={retryState?.id===item.id?retryState.error:null}/>}/>;
}
