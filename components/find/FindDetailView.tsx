import { ICON } from '@/src/theme/controls';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import { CardActionButton } from '@/components/ui/CardActionButton';
import { EmptyState } from '@/components/status/EmptyState';
import {findApi} from '@/src/services/findApi';
import { FailureState } from '@/components/status/FailureState';
import React from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import { Ionicons } from '@expo/vector-icons';
import { FindMerchantLinks } from './FindMerchantLinks';
import { FindImage } from './FindImage';
import { PlaceImage } from '@/components/place/PlaceImage';
import { FindStatusProgress } from './FindStatusProgress';
import { PrivateFindPreview, PrivateFindImage } from './PrivateFindImage';
import { MeasuredFindResult } from './MeasuredFindResult';
import { FindIntentEditor } from './FindIntentEditor';
import { Text } from '@/components/ui/Text';
import { ActionButton } from '@/components/ui/ActionButton';
import { SkeletonBlock } from '@/components/status/SkeletonBlock';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { raisedCardChrome } from '@/src/theme/tokens';
import { CARD_NAME_PROPS } from '@/src/ui/productCardLayout';
import type { FindScreenDetail, FindItem } from '@/src/services/findClient';
import type { ReviewProduct } from '@/src/services/shareReviewApi';
import { findSourceLabel, safeFindUrl } from '@/src/ui/find';
import { canRetryFindSaving, findDetailRows, findDetailStatus, findSuggestionCounts, type FindDetailRow } from '@/src/ui/findDetail';

function FindCardAction({ label, icon, accessibilityLabel, onPress }: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  accessibilityLabel: string;
  onPress(): void;
}) {
  const { tokens } = useThemeMode();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}
      style={({ pressed }) => ({ alignSelf: 'flex-start', maxWidth: '100%', minHeight: MIN_TOUCH_TARGET,
        justifyContent: 'center', opacity: pressed ? tokens.motion.pressOpacity : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space.xxs,
        paddingHorizontal: tokens.space.sm, paddingVertical: tokens.space.xs / 2,
        backgroundColor: tokens.color.primaryFill, borderRadius: tokens.radius.md }}>
        <Ionicons accessible={false} name={icon} size={ICON.compact} color={tokens.color.onPrimary} />
        <Text style={[typeStyle(tokens, 'tileTitle'), { flexShrink: 1, color: tokens.color.onPrimary }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

export type FindDetailViewProps = {
  data: FindScreenDetail | null; loading: boolean; refreshing: boolean; error: string | null; actionError: string | null; pending: string | null;
  onDiscovery?(url: string): void;
  onRefresh(): void; onOriginal(): void; onStash(segment?: 'places'): void; onProduct(id: string): void;
  onShop(row: FindDetailRow): void; onPlace(row: FindDetailRow): void;
  onRetry(kind: 'extraction' | 'saving'): void;
  onMembership(row: NonNullable<FindDetailRow['membership']>, restore: boolean): void;
  onSaveIntent(value: FindItem['intent']): Promise<boolean>;
  options: ReviewProduct[]; optionsLoaded: boolean;
  onDecide(sourceId: string, key: string, action: 'save' | 'dismiss'): void;
};
export function FindDetailView(props: FindDetailViewProps) {
  const { tokens } = useThemeMode(), { data, pending } = props;
  if (props.loading && !data) return <View accessibilityLabel="Loading find" style={{ padding: tokens.space.md, gap: tokens.space.md }}><SkeletonBlock height={112} radius={tokens.radius.lg} /><SkeletonBlock height={80} radius={tokens.radius.md} /><SkeletonBlock height={88} radius={tokens.radius.md} /></View>;
  if (!data) return <FailureState error={props.error} message="This find is unavailable." onRetry={props.onRefresh} fill />;

  const image = safeFindUrl(data.thumbnailUrl), status = findDetailStatus(data), rows = findDetailRows(data, data.capabilities.suggestions ? props.options : []);
  const statusColor = status.tone === 'error' ? tokens.color.danger : status.tone === 'success' ? tokens.color.successText : status.tone === 'empty' ? tokens.color.textMuted : tokens.color.warning;
  const progressActive = data.outcome.extractionActive || data.outcome.stashSync === 'pending' || status.tone === 'queued';
  const sourceInfo = <View style={{gap:tokens.space.xxs}}><Text accessibilityRole="header" numberOfLines={2} style={typeStyle(tokens,'sectionTitle')}>{data.title || (data.sourceType==='image'?'Your image':'Your captured link')}</Text><Text style={typeStyle(tokens,'caption')}>{data.sourceType==='image'?'Image':findSourceLabel(data.sourceType)}{Number.isNaN(Date.parse(data.createdAt))?'':` · ${new Date(data.createdAt).toLocaleDateString()}`}</Text></View>;
  const header = <View style={{ gap: tokens.space.md }}>
    <View style={{paddingVertical:tokens.space.xs}}>
      {data.sourceType==='image' ? <PrivateFindPreview key={data.id} id={data.id} compact>{sourceInfo}</PrivateFindPreview> : <View style={{flexDirection:'row',gap:tokens.space.sm,alignItems:'flex-start'}}>
        {image ? <FindImage url={image} cacheKey={data.id} style={{width:96,height:96,borderRadius:tokens.radius.md}} /> : <View style={{width:96,height:96,borderRadius:tokens.radius.md,backgroundColor:tokens.color.surfaceSubtle,alignItems:'center',justifyContent:'center'}}><Ionicons name="film-outline" size={26} color={tokens.color.textMuted}/></View>}
        <View style={{flex:1,minWidth:0,alignItems:'flex-start',gap:tokens.space.xxs}}>{sourceInfo}{safeFindUrl(data.sourceUrl) ? <Pressable accessibilityRole="link" accessibilityLabel="Open original link" onPress={props.onOriginal} style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:tokens.space.xxs}}><Ionicons name="open-outline" size={ICON.inline} color={tokens.color.text}/><Text style={[typeStyle(tokens,'caption'),{color:tokens.color.text,fontFamily:tokens.fontFamily.semibold}]}>View original</Text></Pressable> : null}</View>
      </View>}
    </View>
    <View accessibilityLiveRegion="polite" style={{borderWidth:tokens.stroke.thin,borderColor:statusColor,borderRadius:tokens.radius.lg,padding:tokens.space.sm,gap:tokens.space.sm}}>
      <View style={{flexDirection:'row',gap:tokens.space.sm,alignItems:'flex-start'}}>
      <Ionicons name={status.icon} size={ICON.toolbar} color={statusColor}/><View style={{flex:1,gap:tokens.space.xxs}}><Text style={typeStyle(tokens,'sectionTitle')}>{status.label}</Text><Text style={typeStyle(tokens,'caption')}>{status.message}</Text>
        {canRetryFindSaving(data) ? <Pressable accessibilityRole="button" accessibilityLabel="Retry saving to My Stash" accessibilityState={{disabled:Boolean(pending),busy:pending==='retry:saving'}} disabled={Boolean(pending)} onPress={()=>props.onRetry('saving')} style={{minHeight:48,alignSelf:'flex-start',justifyContent:'center'}}><Text style={[typeStyle(tokens,'tileTitle'),{color:tokens.color.text}]}>{pending==='retry:saving'?'Retrying…':'Retry saving'}</Text></Pressable>:null}
      </View></View>
      {progressActive && <FindStatusProgress color={statusColor} active label={status.label} />}
    </View>
    {data.outcome.canRetryExtraction ? <ActionButton wrapLabel minTouchHeight={48} label="Retry finding" disabled={Boolean(pending)} pending={pending === 'retry:extraction'} onPress={() => props.onRetry('extraction')} /> : null}
    {props.error || props.actionError ? <FailureState error={props.actionError ?? props.error} variant="inline" onRetry={props.onRefresh} /> : null}
    <Text accessibilityRole="header" style={typeStyle(tokens,'sectionTitle')}>Your finds</Text>
    {data.products.some(p=>p.matchKind==='possible' && !p.listingActions?.length) ? <Text style={typeStyle(tokens,'caption')}>{findSuggestionCounts(data,props.options).confirmed} confirmed products · {data.outcome.discoveryProducts??findSuggestionCounts(data,props.options).possible} {data.outcome.discoveryProducts?'search suggestions':'possible matches'}{props.optionsLoaded ? ` · ${findSuggestionCounts(data,props.options).styles} similar styles` : ''}{findSuggestionCounts(data,props.options).selected ? ` · ${findSuggestionCounts(data,props.options).selected} saved suggestions` : ''}</Text> : null}
    {Boolean(data.noteTies?.length) && <Text style={typeStyle(tokens,'caption')}>Several finds match your note. Choose the one you meant.</Text>}
    {!rows.length ? (data.outcome.extractionActive ? <Text style={typeStyle(tokens,'bodyMuted')}>Results will appear as they become available.</Text> : <EmptyState icon="sparkles-outline" title="No products or places to show." />) : null}
  </View>;
  return <FlatList data={rows} keyExtractor={row => row.key} contentContainerStyle={{ padding: tokens.space.md, paddingBottom: tokens.space.xl, gap: tokens.space.sm }}
    keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets refreshing={props.refreshing} onRefresh={props.onRefresh} ListHeaderComponent={header}
    renderItem={({ item: row }) => {
      const finding = row.membership?.kind === 'finding' ? row.membership : null;
      const saving = finding !== null && pending === `finding:${finding.id}`;
      const discovery = props.onDiscovery && row.discovery;
      const name = <Text {...CARD_NAME_PROPS} style={typeStyle(tokens, 'cardTitle')}>{row.title}</Text>;
      const content=(thumbnail:React.ReactNode,attribution?:React.ReactNode)=><>{thumbnail}
      <View style={{flex:1,minWidth:0,alignItems:'flex-start'}}>{row.openProductId ? <Pressable accessibilityRole="button" accessibilityLabel={`View product ${row.title}`} onPress={()=>props.onProduct(row.openProductId!)} style={{alignSelf:'stretch'}}>{name}</Pressable> : name}{row.matchLabel ? <Text style={typeStyle(tokens,'caption')}>{row.matchLabel}</Text> : null}{row.subtitle ? <Text style={typeStyle(tokens,'caption')}>{row.subtitle}</Text> : null}{attribution}
        {finding && row.saved && (
              <View accessible accessibilityLabel={`${row.title} saved privately to My Stash`}
                accessibilityLiveRegion="polite" style={{ flexDirection: 'row',
                  alignItems: 'center', gap: tokens.space.xxs, paddingTop: tokens.space.xxs }}>
                <Ionicons accessible={false} name="bookmark" size={ICON.compact} color={tokens.color.accent} />
                <Text style={typeStyle(tokens, 'tileMeta')}>In My Stash</Text>
              </View>
        )}
        {row.openProductId && !row.listingActions?.length ? <FindCardAction label="Buying options" icon="bag-handle-outline" accessibilityLabel={`Buying options, ${row.title}`} onPress={()=>props.onShop(row)} /> : row.placeSearch ? <FindCardAction label={row.placeSearch.label} icon="open-outline" accessibilityLabel={`View ${row.title} on Google`} onPress={()=>props.onPlace(row)} /> : null}
        {!row.saved && !row.removed && row.membership && data.noteTies?.includes(row.membership.id) ?
          <FindCardAction label="Stash this match" icon="bookmark-outline" accessibilityLabel={`Stash ${row.title}`}
            onPress={()=>props.onMembership(row.membership!,true)}/> : null}
        {row.removed && row.membership ? <Pressable accessibilityRole="button" accessibilityLabel={`Restore ${row.title} to My Stash`} disabled={Boolean(pending)} onPress={()=>props.onMembership(row.membership!,true)} style={{minHeight:48,justifyContent:'center'}}><Text style={[typeStyle(tokens,'tileTitle'),{color:tokens.color.text}]}>Restore to My Stash</Text></Pressable>:null}
        {row.candidate ? <View><ActionButton wrapLabel minTouchHeight={48} label={row.matchLabel==='Possible match'?'Save possible match':row.matchLabel==='Similar styles'?'Save similar style':'Save similar product'} pending={pending===row.key} disabled={Boolean(pending)} onPress={()=>props.onDecide(row.candidate!.sourceId,row.candidate!.key,'save')}/><ActionButton wrapLabel minTouchHeight={48} label="Dismiss suggestion" variant="quiet" disabled={Boolean(pending)} onPress={()=>props.onDecide(row.candidate!.sourceId,row.candidate!.key,'dismiss')}/></View>:null}
      </View>
      {row.membership && !row.removed && (row.membership.kind!=='finding'||row.saved) ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${row.title} from My Stash`} accessibilityState={{disabled:Boolean(pending)}} disabled={Boolean(pending)} onPress={()=>props.onMembership(row.membership!,false)} style={{width: MIN_TOUCH_TARGET,height: MIN_TOUCH_TARGET,alignItems:'center',justifyContent:'center',alignSelf:'flex-start'}}><Ionicons name="trash-outline" size={ICON.inline} color={tokens.color.textMuted}/></Pressable>:null}
</>;
      const thumbnailStyle={width:64,height:64,borderRadius:tokens.radius.md};
      const privatePreview=row.key.startsWith('product:') ? <PrivateFindImage id={data.id} similarImage={row.similarImage}
        productId={data.sourceType==='image'?undefined:row.key.slice('product:'.length)} style={thumbnailStyle}/> : undefined;
      const productImage=<FindImage url={row.image} cacheKey={row.key} style={thumbnailStyle}
        fallback={privatePreview} placeholder="bag-handle-outline"/>;
      const thumbnail=row.openProductId ? <Pressable accessibilityRole="button"
        accessibilityLabel={`View product ${row.title} image`} onPress={()=>props.onProduct(row.openProductId!)}>
        {productImage}</Pressable> : productImage;
      return <MeasuredFindResult row={row} style={{ ...raisedCardChrome(tokens), padding: tokens.space.sm }}>
        <View style={{flexDirection:'row', gap:tokens.space.sm, alignItems:'center'}}>
        {row.key.startsWith('place:') ? <PlaceImage allowVenuePhoto sourcePreview={data.sourceType==='image' ? null : image}
          sourceCapture={data.sourceType==='image' ? <PrivateFindImage id={data.id} style={{width:'100%',height:'100%',position:'absolute'}}/> : null} placeId={row.placeId??null} leadId={row.photoLeadId} name={row.title} importId={data.id} width={128} style={{width:64,height:64,borderRadius:tokens.radius.md}}>
          {({image,attribution})=>content(image,attribution)}
        </PlaceImage> : content(thumbnail)}
        </View>
        {Boolean(row.listingActions?.length) && <FindMerchantLinks exact={Boolean(row.openProductId)} listings={row.listingActions!} title={row.title}
          onOpen={async action => {
            try {
              const result = await findApi.resolveListing(data.id, row.key.slice('product:'.length), action.id, action.country);
              props.onDiscovery?.(result.url);
            } catch {
              Alert.alert('Listing unavailable', 'Refresh this Find to see current merchant links.');
              props.onRefresh();
            }
          }} />}
        {(discovery || (finding && !row.removed && !row.saved)) && (
          <View style={{ marginTop: tokens.space.sm, borderTopWidth: tokens.stroke.thin,
            borderTopColor: tokens.color.border, paddingTop: tokens.space.xxs, flexDirection: 'row',
            flexWrap: 'wrap', alignItems: 'center', columnGap: tokens.space.sm }}>
            {discovery?.kind === 'google_search' ? (
              <CardActionButton compact icon="search-outline" label={discovery.label} sources={[discovery.url]}
                accessibilityLabel={`${discovery.label}, ${row.title}`} onPress={() => props.onDiscovery?.(discovery.url)} />
            ) : discovery && <FindCardAction icon="search-outline" label={discovery.label}
              accessibilityLabel={`${discovery.label}, ${row.title}`} onPress={() => props.onDiscovery?.(discovery.url)} />}
            {finding && !row.removed && !row.saved && (
              <Pressable accessibilityRole="button" accessibilityLabel={`Add ${row.title} privately to My Stash`}
                accessibilityState={{ disabled: Boolean(pending), busy: saving }} disabled={Boolean(pending)}
                onPress={() => props.onMembership(finding, true)}
                style={({ pressed }) => ({ marginLeft: 'auto', minHeight: MIN_TOUCH_TARGET, maxWidth: '100%',
                  flexDirection: 'row', alignItems: 'center', gap: tokens.space.xxs,
                  opacity: pressed || (pending && !saving) ? tokens.motion.pressOpacity : 1 })}>
                {saving ? <ActivityIndicator size="small" color={tokens.color.accent} />
                  : <Ionicons accessible={false} name="bookmark-outline" size={ICON.compact} color={tokens.color.accent} />}
                <Text style={[typeStyle(tokens, 'caption'), { color: tokens.color.accent,
                  fontFamily: tokens.fontFamily.semibold, flexShrink: 1 }]}>{saving ? 'Saving…' : 'Add to Stash'}</Text>
              </Pressable>
            )}
          </View>
        )}
      </MeasuredFindResult>;
    }}
    ListFooterComponent={<View style={{gap:tokens.space.md,marginTop:tokens.space.md}}>
      {data.capabilities.intent ? <FindIntentEditor key={data.id} intent={data.intent} busy={Boolean(pending)} onSave={props.onSaveIntent} /> : data.intent.note ? <Text style={typeStyle(tokens,'bodyMuted')}>{data.intent.note}</Text> : null}
    </View>} />;
}
