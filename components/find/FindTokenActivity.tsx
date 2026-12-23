import { ICON } from '@/src/theme/controls';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { ActionButton } from '@/components/ui/ActionButton';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { METRICS, FIND_TOKEN_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import { findApi } from '@/src/services/findApi';
import type { TokenEntry, TokenFilter, TokenPage } from '@/src/services/findClient';
import { MaterialCommunityIcons } from '@expo/vector-icons';

const compactBalance = new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1});
export const compactTokenCount = (count: number) => compactBalance.format(count) + (count === 1 ? ' token' : ' tokens');
export const tokenCount = (count: number) => count.toLocaleString() + (Math.abs(count) === 1 ? ' token' : ' tokens');
export const localTime = (date: string) => new Date(date).toLocaleTimeString(undefined, {hour:'numeric', minute:'2-digit'});
export function localDay(value: string) {
  const date = new Date(value), today = new Date(), yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'});
}
export function TokenIcon({size = 20, color}: {size?: number; color: string}) {
  return <View accessible={false} style={{width:size,height:size,alignItems:'center',justifyContent:'center'}}>
    <MaterialCommunityIcons name="hexagon-outline" size={size} color={color}/>
    <View style={[StyleSheet.absoluteFill,{alignItems:'center',justifyContent:'center'}]}>
      <Ionicons name="add" size={size * 0.6} color={color}/>
    </View>
  </View>;
}
export function TokenAction({label, icon, primary, onPress}: {
  label: string; icon: React.ComponentProps<typeof Ionicons>['name']; primary?: boolean; onPress: () => void;
}) {
  const t = useThemeTokens(), colors = FIND_TOKEN_COLORS[t.mode];
  const ink = primary ? colors.onFill : colors.ink;
  return <Pressable accessibilityRole="button" onPress={onPress} style={({pressed}) => ({
    minHeight: 48, borderRadius: t.radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: t.space.xs, backgroundColor: primary ? colors.fill : 'transparent', opacity: pressed ? 0.8 : 1,
  })}>
    <Text style={[typeStyle(t,'tileTitle'),{color:ink}]}>{label}</Text><Ionicons name={icon} size={ICON.compact} color={ink}/>
  </Pressable>;
}
function EntryRow({entry, first, last, preview}: {entry: TokenEntry; first: boolean; last: boolean; preview: boolean}) {
  const t = useThemeTokens(), radius = preview ? 0 : t.radius.lg;
  const color = entry.amount > 0 ? FIND_TOKEN_COLORS[t.mode].credit : t.color.text;
  return <View style={{flexDirection:'row',alignItems:'center',gap:t.space.sm,paddingVertical:t.space.sm,
    paddingHorizontal:preview?0:t.space.sm,backgroundColor:t.color.surface,borderColor:t.color.divider,
    borderTopWidth:first&&!preview?1:0,borderBottomWidth:1,borderLeftWidth:preview?0:1,borderRightWidth:preview?0:1,
    borderTopLeftRadius:first?radius:0,borderTopRightRadius:first?radius:0,borderBottomLeftRadius:last?radius:0,borderBottomRightRadius:last?radius:0}}>
    <View style={{width:34,height:34,alignItems:'center',justifyContent:'center',borderRadius:t.radius.sm,
      backgroundColor:entry.recharge?FIND_TOKEN_COLORS[t.mode].creditTint:FIND_TOKEN_COLORS[t.mode].tint}}>
      {entry.recharge?<TokenIcon size={18} color={color}/>:<Ionicons name="sparkles-outline" size={ICON.inline} color={FIND_TOKEN_COLORS[t.mode].ink}/>}
    </View>
    <View style={{flex:1,gap:METRICS.space.hair}}><Text style={typeStyle(t,'tileTitle')}>{entry.title}</Text>
      <Text style={typeStyle(t,'tileMeta')}>{localTime(entry.happened_at)}</Text></View>
    <Text style={[typeStyle(t,'tileTitle'),{color}]}>{entry.amount>0?'+':'−'}{tokenCount(Math.abs(entry.amount))}</Text>
  </View>;
}

/** Key by account and filter. Cursor pages always belong to that same query. */
export function TokenEntries({owner, filter, preview=false, onEmptyAction, header}: {
  owner:string; filter:TokenFilter; preview?:boolean; onEmptyAction?:()=>void; header?:React.ReactElement;
}) {
  const t=useThemeTokens();
  const [page,setPage]=useState<TokenPage>();
  const [busy,setBusy]=useState(true), [error,setError]=useState(false);
  const [request,setRequest]=useState({cursor:undefined as string|undefined, sequence:0});
  const locked=useRef(false);
  useEffect(()=>{
    let active=true;
    findApi.tokenActivity(owner,filter,preview?2:20,request.cursor).then(result=>{
      if(active) setPage(previous=>({entries:request.cursor?[...(previous?.entries??[]),...result.entries]:result.entries,next:result.next}));
    }).catch(()=>{if(active)setError(true);}).finally(()=>{if(active){locked.current=false;setBusy(false);}});
    return ()=>{active=false;};
  },[owner,filter,preview,request]);
  const load=()=>{
    if(locked.current || busy)return;
    locked.current=true; setBusy(true);setError(false);
    setRequest(old=>({cursor:page?.next??undefined,sequence:old.sequence+1}));
  };
  const footer=busy?<ActivityIndicator accessibilityLabel="Loading token activity" color={FIND_TOKEN_COLORS[t.mode].ink}/>:
    error?<ActionButton variant="quiet" label="Couldn’t load activity. Retry" onPress={load}/>:
    !preview&&page?.next?<TokenAction label="Show older activity" icon="chevron-down" onPress={load}/>:null;
  const entries=page?.entries??[];
  if(preview) return <View>{entries.map((entry,i)=><EntryRow key={entry.id} entry={entry} first={i===0} last={i===entries.length-1} preview/>)}
    {!busy&&!error&&!entries.length&&<Text style={typeStyle(t,'caption')}>No token activity yet</Text>}{footer}</View>;
  const groups=new Map<string,TokenEntry[]>();
  for(const entry of entries){const day=localDay(entry.happened_at);const group=groups.get(day);if(group)group.push(entry);else groups.set(day,[entry]);}
  return <SectionList sections={Array.from(groups,([title,data])=>({title,data}))} keyExtractor={item=>item.id}
    stickySectionHeadersEnabled={false} contentContainerStyle={{paddingHorizontal:t.space.md,paddingBottom:t.space.xl}}
    ListHeaderComponent={header} renderSectionHeader={({section})=><Text style={[typeStyle(t,'tileTitle'),{marginTop:t.space.md,marginBottom:t.space.xs}]}>{section.title}</Text>}
    renderItem={({item,index,section})=><EntryRow entry={item} first={index===0} last={index===section.data.length-1} preview={false}/>}
    ListFooterComponent={<View style={{marginTop:t.space.md}}>{footer}</View>}
    ListEmptyComponent={!busy&&!error?<View style={{marginTop:t.space.md,borderWidth:1,borderColor:t.color.border,borderRadius:t.radius.lg,
      padding:t.space.lg,alignItems:'center',gap:t.space.sm,backgroundColor:t.color.surface}}>
      <View style={{padding:t.space.sm,borderRadius:t.radius.md,backgroundColor:FIND_TOKEN_COLORS[t.mode].tint}}><Ionicons name="time-outline" size={ICON.toolbar} color={FIND_TOKEN_COLORS[t.mode].ink}/></View>
      <Text style={typeStyle(t,'sectionTitle')}>{filter==='all'?'No token activity yet':'No '+filter+' yet'}</Text>
      <Text style={[typeStyle(t,'caption'),{textAlign:'center'}]}>Finds you start and recharges you receive will appear here.</Text>
      {onEmptyAction&&<TokenAction label={filter==='all'?'Go back':'Show all activity'} icon="chevron-forward" onPress={onEmptyAction}/>}
    </View>:null}/>;
}
