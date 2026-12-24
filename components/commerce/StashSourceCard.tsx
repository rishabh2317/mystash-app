import { PrivateProductThumbnail } from '@/components/commerce/PrivateProductThumbnail';
import { METRICS } from '@/src/theme/tokens';
import { ICON } from '@/src/theme/controls';
import { merchantProviders } from '@/src/ui/merchantProviders';
import { MerchantBadgeStack } from '@/components/commerce/MerchantBadges';
import React, {useState} from 'react';
import {Image} from 'expo-image';
import {Ionicons} from '@expo/vector-icons';
import {Pressable,StyleSheet,View} from 'react-native';
import {Text} from '@/components/ui/Text';
import {useThemeMode} from '@/contexts/ThemeContext';
import {informationCardShadow} from '@/src/theme/tokens';
import {typeStyle} from '@/src/theme/typography';
import {stashRelativeTime} from '@/src/ui/bag';
import {sourceCollageSlots} from '@/src/ui/stashSourceCollage';
import type {SavedSourceTile} from '@/src/ui/savedFindSource';

export function SourceThumbnail({source}:{source:SavedSourceTile}){
  const {tokens}=useThemeMode(), [failed,setFailed]=useState<string[]>([]);
  const slots=sourceCollageSlots(source);
  const cell=(index:number)=><View key={index} style={{flex:1,minWidth:0,minHeight:0,overflow:'hidden',backgroundColor:tokens.color.surfaceSubtle,borderRadius:tokens.radius.sm}}>
    {slots[index]?.image && !failed.includes(slots[index].image!) ? <Image source={{uri:slots[index].image!}} contentFit="cover" style={StyleSheet.absoluteFill} onError={()=>setFailed(previous=>[...previous,slots[index].image!])} accessibilityLabel="Saved result preview"/> : <View style={{flex:1,alignItems:'center',justifyContent:'center'}}><Ionicons name="albums-outline" color={tokens.color.textMuted} size={ICON.card}/></View>}
    {slots[index]?.more ? <View style={[StyleSheet.absoluteFill,{backgroundColor:tokens.overlay.scrim,alignItems:'center',justifyContent:'center'}]}><Text style={[typeStyle(tokens,'tileTitle'),{color:tokens.color.onPrimary}]}>+{slots[index].more}</Text></View>:null}
  </View>;
  const group=(indexes:number[],style:object={})=><View style={[{flex:1,flexDirection:'row',gap:METRICS.space.badgeInset,minHeight:0},style]}>{indexes.map(cell)}</View>;
  const collage=slots.length===1?cell(0):slots.length===2?group([0,1]):slots.length===3?<View style={{flex:1,flexDirection:'row',gap:METRICS.space.badgeInset}}>{cell(0)}<View style={{flex:1,gap:METRICS.space.badgeInset}}>{cell(1)}{cell(2)}</View></View>:<View style={{flex:1,gap:METRICS.space.badgeInset}}>{group([0,1])}{group([2,3])}</View>;
  return <View pointerEvents="none" style={{width:'100%',aspectRatio:1,overflow:'hidden',borderRadius:tokens.radius.md,backgroundColor:tokens.color.surfaceSubtle}}>{source.sourceType==='image' ? <PrivateProductThumbnail id={source.id} style={StyleSheet.absoluteFill}/> : source.thumbnailUrl && !failed.includes(source.thumbnailUrl)
      ? <Image source={{uri:source.thumbnailUrl}} contentFit="cover" style={StyleSheet.absoluteFill} onError={()=>setFailed(previous=>[...previous,source.thumbnailUrl!])}/> : source.youtubeId && /^[A-Za-z0-9_-]{11}$/.test(source.youtubeId) && !failed.includes(source.youtubeId) && !slots.some(slot=>slot.image&&!failed.includes(slot.image))
      ? <Image source={{uri:`https://i.ytimg.com/vi/${source.youtubeId}/hqdefault.jpg`}} contentFit="cover" style={StyleSheet.absoluteFill}
          accessibilityLabel="YouTube source thumbnail" onError={()=>setFailed(previous=>[...previous,source.youtubeId!])}/> : slots.some(slot=>slot.image) ? collage : <View style={{flex:1,alignItems:'center',justifyContent:'center'}}><Ionicons name={source.sourceType==='youtube'?'logo-youtube':source.sourceType==='instagram'?'logo-instagram':'link-outline'} size={22} color={tokens.color.textMuted}/></View>}</View>;
}

export function StashSourceCard({source,width,onPress}:{source:SavedSourceTile;width:number;onPress():void}){
  const {tokens}=useThemeMode();
  const count=source.savedProducts+source.savedPlaces;
  const title=source.title?.trim()||({image:'Your image',youtube:'YouTube Short',instagram:'Instagram Reel',web:'Saved link'}[source.sourceType]);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${count} saved items`} onPress={onPress} style={({pressed})=>[{width,opacity:pressed?tokens.motion.pressOpacity:1}]}>
    <View style={{borderRadius:tokens.radius.md,backgroundColor:tokens.color.canvasSoft,...informationCardShadow(tokens)}}>
      <SourceThumbnail source={source}/>
    </View>
    <View style={{paddingHorizontal:METRICS.space.hair,paddingTop:tokens.space.xs,gap:METRICS.space.hair}}>
      <Text numberOfLines={1} style={[typeStyle(tokens,'tileMeta'),{color:tokens.color.text,fontFamily:tokens.fontFamily.medium}]}>{title}</Text>
      <View style={{flexDirection:'row',alignItems:'center',gap:tokens.space.xxs,flexWrap:'wrap'}}>
        <Text style={typeStyle(tokens,'tileMeta')}>{stashRelativeTime(source.createdAt)??''}</Text>
        <MerchantBadgeStack compact providers={merchantProviders(source.merchantProviders ?? [])} />
      </View>
    </View>
  </Pressable>;
}
