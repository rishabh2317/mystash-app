import { MerchantBadges } from '@/components/commerce/MerchantBadges';
import { FailureState } from '@/components/status/FailureState';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { outlineCardChrome } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';
import type { FindItem } from '@/src/services/findClient';
import { findResultLabel, findSourceLabel } from '@/src/ui/find';
import { findDetailStatus } from '@/src/ui/findDetail';
import { findActivityExpanded, findActivityProgress, findActivityRevision, type FindActivityPreview } from '@/src/ui/findDashboard';
import { createFindActivityPreviewController } from '@/src/state/findActivityPreviewController';
import { findApi } from '@/src/services/findApi';
import { shareActivityRelativeTime } from '@/src/ui/shareActivity';
import { FindStatusProgress } from './FindStatusProgress';
import { FindImage } from './FindImage';
import { PrivateFindImage } from './PrivateFindImage';
import { PlaceImage } from '@/components/place/PlaceImage';

export function FindActivityPreviewRows({rows,onOpen}:{rows:FindActivityPreview[];onOpen():void}){
  const {tokens}=useThemeMode();
  return <>{rows.map(row=>{
    const content=(image:React.ReactNode,attribution?:React.ReactNode)=><>{image}<View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={typeStyle(tokens,'cardTitle')}>{row.title}</Text><Text numberOfLines={1} style={typeStyle(tokens,'tileMeta')}>{row.note}</Text>{attribution}</View></>;
    return <Pressable key={row.key} accessibilityRole="button" accessibilityLabel={`View ${row.title} in Find`} onPress={onOpen} style={{flexDirection:'row',alignItems:'center',gap:tokens.space.sm,minHeight:48}}>
      {row.kind==='place'?<PlaceImage showShareLabel={false} sourcePreview={row.imageUrl} placeId={row.placeId??null} leadId={row.photoLeadId} importId={row.importId} name={row.title} width={128} style={{width:42,height:42,borderRadius:tokens.radius.sm}}>
        {({image,attribution})=>content(image,attribution)}
      </PlaceImage>:content(<FindImage url={row.imageUrl} cacheKey={row.key} placeholder="cube-outline" style={{width:42,height:42,borderRadius:tokens.radius.sm}}/>)}
    </Pressable>;
  })}</>;
}

export function FindActivity({item,owner,onOpen,onRetry,busy,error,historyRow=false}:{item:FindItem;owner:string|null;onOpen():void;onRetry(kind:'extraction'|'saving'):void;busy:boolean;error:string|null;historyRow?:boolean}){
  const {tokens}=useThemeMode();
  const [choice,setChoice]=useState<{id:string;expanded:boolean}|null>(()=>({id:item.id,expanded:!historyRow && findActivityExpanded(item,null)}));
  const working=item.outcome.extractionActive||item.outcome.stashSync==='pending';
  const previousWork=useRef(working);
  useEffect(()=>{if(working&&!previousWork.current)setChoice({id:item.id,expanded:true});previousWork.current=working;},[working,item.id]);
  const expandable = item.outcome.category === 'processing';
  const expanded=expandable && findActivityExpanded(item,choice);
  const status=findDetailStatus(item);
  const revision=findActivityRevision(item),hasResults=item.outcome.foundProducts+item.outcome.foundPlaces+item.outcome.savedProducts+(item.outcome.discoveryProducts??0)>0;
  const completed=!working && item.outcome.category==='completed';
  const searchOnly=completed && item.outcome.savedProducts===0 && item.outcome.foundProducts+item.outcome.foundPlaces===0 && (item.outcome.discoveryProducts ?? 0)>0;
  const message=searchOnly ? 'Exact item unconfirmed. Open this Find to explore suggestions.' : status.message;
  const checks=findActivityProgress(item);
  const bothChecked=checks[0]==='Products: checked' && checks[1]==='Places: checked';
  const controllerRef=useRef<ReturnType<typeof createFindActivityPreviewController>|null>(null);
  if(!controllerRef.current)controllerRef.current=createFindActivityPreviewController(findApi);
  const controller=controllerRef.current;
  const preview=useSyncExternalStore(controller.subscribe,controller.getState,controller.getState);
  useEffect(()=>{controller.configure(owner,item.id,revision,expanded || (completed && !historyRow),hasResults);},[controller,owner,item.id,revision,expanded,completed,historyRow,hasResults]);
  useEffect(()=>()=>controller.clear(),[controller]);
  const visiblePreview=preview.owner===owner&&preview.id===item.id&&preview.revision===revision;
  const title = item.title || findSourceLabel(item.sourceType);
  const providers = visiblePreview && preview.providers?.length ? preview.providers : item.merchantProviders ?? [];
  return <View style={{...outlineCardChrome(tokens),borderWidth:tokens.stroke.thin,borderRadius:tokens.radius.lg}}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title}. ${status.label}. ${findResultLabel(item)}`}
      onPress={onOpen} style={{padding:tokens.space.sm,gap:tokens.space.xs}}>
      <View style={{flexDirection:'row',gap:tokens.space.sm,minHeight:64}}>
        <View style={{width:80,height:64,borderRadius:tokens.radius.md,overflow:'hidden',backgroundColor:tokens.color.surfaceSubtle}}>
          {item.sourceType==='image'?<PrivateFindImage id={item.id} showShareLabel={false} style={{width:'100%',height:'100%'}}/>:<FindImage url={item.thumbnailUrl} cacheKey={item.id} style={{width:'100%',height:'100%'}}/>}
        </View>
        <View style={{flex:1,minWidth:0,gap:tokens.space.xxs}}>
          <Text numberOfLines={2} style={[typeStyle(tokens,'cardTitle'),{paddingRight:expandable ? 44 : 0}]}>{title}</Text>
          <View style={{flexDirection:'row',alignItems:'flex-end',gap:tokens.space.xs}}>
            <View style={{flex:1,minWidth:0}}>
              <Text style={typeStyle(tokens,'tileMeta')}>{findResultLabel(item)}</Text>
              <Text style={typeStyle(tokens,'tileMeta')}>{completed ? '' : status.label + ' · '}{shareActivityRelativeTime(item.createdAt)}</Text>
            </View>
            <MerchantBadges sources={providers}/>
          </View>
        </View>
      </View>
    </Pressable>
    {expanded?<Pressable accessible={false} onPress={onOpen} style={{borderTopWidth:tokens.stroke.thin,borderTopColor:tokens.color.divider,padding:tokens.space.sm,gap:tokens.space.xs}}>
      <View style={{flexDirection:'row',alignItems:'center',gap:tokens.space.xs}}>
        <Ionicons accessible={false} name={completed?'checkmark-circle-outline':status.icon} size={18}
          color={completed?tokens.color.success:status.tone==='error'?tokens.color.danger:tokens.color.accent}/>
        <Text style={[typeStyle(tokens,'tileTitle'),{flexShrink:1}]}>{completed?'Completed':status.label}</Text>
      </View>
      <Text accessibilityLiveRegion="polite" style={typeStyle(tokens,'caption')}>{message}</Text>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:tokens.space.sm}}>
        {bothChecked ? <Text style={typeStyle(tokens,'tileMeta')}>Products and places checked</Text>
          : checks.map(line=><Text key={line} style={typeStyle(tokens,'tileMeta')}>{line}</Text>)}
      </View>
      {working && <FindStatusProgress color={tokens.color.accent} active label={status.label}/>}
      {hasResults&&visiblePreview&&preview.loading&&!preview.loaded?<Text style={typeStyle(tokens,'tileMeta')}>Loading found items…</Text>:null}
      {hasResults&&visiblePreview?<FindActivityPreviewRows rows={preview.items} onOpen={onOpen}/>:null}
      {hasResults&&visiblePreview&&preview.error?<Text style={typeStyle(tokens,'tileMeta')}>Preview unavailable. Open this Find to see its results.</Text>:null}
      {error?<FailureState error={error} variant="inline"/>:null}
      {item.outcome.canRetryExtraction?<Pressable accessibilityRole="button" disabled={busy} onPress={()=>onRetry('extraction')} style={{minHeight:44,justifyContent:'center',alignSelf:'flex-start'}}><Text style={typeStyle(tokens,'link')}>{busy?'Retrying…':'Retry finding'}</Text></Pressable>:null}
      {item.outcome.canRetrySaving && item.outcome.stashSync==='failed'?<Pressable accessibilityRole="button" disabled={busy} onPress={()=>onRetry('saving')} style={{minHeight:44,justifyContent:'center',alignSelf:'flex-start'}}><Text style={typeStyle(tokens,'link')}>{busy?'Retrying…':'Retry saving'}</Text></Pressable>:null}
    </Pressable>:null}
    {expandable && <Pressable accessibilityRole="button" accessibilityLabel={`${expanded?'Collapse':'Expand'} ${title}`}
      accessibilityState={{expanded}} onPress={()=>setChoice({id:item.id,expanded:!expanded})}
      style={{position:'absolute',right:2,top:2,width:44,height:44,alignItems:'center',justifyContent:'center'}}>
      <View style={{width:32,height:32,borderRadius:tokens.radius.sm,backgroundColor:tokens.color.surfaceSubtle,
        alignItems:'center',justifyContent:'center'}}>
        <Ionicons name={expanded?'chevron-up-outline':'chevron-down-outline'} size={18} color={tokens.color.textMuted}/>
      </View>
    </Pressable>}
  </View>;
}
