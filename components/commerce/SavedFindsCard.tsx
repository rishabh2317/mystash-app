import { METRICS } from '@/src/theme/tokens';
import { responsiveLayout } from '@/src/theme/responsive';
import { ICON } from '@/src/theme/controls';
import {Ionicons} from '@expo/vector-icons';
import {useFocusEffect} from 'expo-router';
import React,{useCallback,useState} from 'react';
import {Pressable,useWindowDimensions,View} from 'react-native';
import {Text} from '@/components/ui/Text';
import {useThemeMode} from '@/contexts/ThemeContext';
import {findApi} from '@/src/services/findApi';
import {myStashChrome} from '@/src/theme/tokens';
import {typeStyle} from '@/src/theme/typography';
import {savedFindSource,type SavedSourceTile} from '@/src/ui/savedFindSource';
import {SourceThumbnail} from './StashSourceCard';

export function SavedFindsCard({owner,revision,onOpen}:{owner:string;revision:string;onOpen():void}) {
  const {tokens:t}=useThemeMode();
  const {compact} = responsiveLayout(useWindowDimensions());
  const chrome = myStashChrome(t);
  const [preview,setPreview]=useState<{items:SavedSourceTile[];count:number}|null>(null);
  const [failed,setFailed]=useState(false);
  useFocusEffect(useCallback(()=>{
    let active=true;
    setFailed(false);
    findApi.list({filter:'saved',limit:3}).then(page=>{
      if(active && page.ownerId===owner)setPreview({items:page.items.map(savedFindSource),count:page.counts.saved});
    }).catch(()=>{if(active)setFailed(true)});
    return ()=>{active=false};
  },[owner,revision]));
  const subtitle=preview ? `${preview.count} recent Find${preview.count===1?'':'s'}` : failed?'View saved Finds':'Loading…';
  return <Pressable accessibilityRole="button" accessibilityLabel={`Saved from your Finds, ${subtitle}`} onPress={onOpen}
    style={({pressed})=>({backgroundColor:pressed?chrome.pressed:chrome.panel,
      borderColor:chrome.edge,borderWidth:t.stroke.thin,borderRadius:t.radius.xl,
      marginHorizontal:t.space.screenGutter,padding:t.space.cardPadding,minHeight:68,flexDirection:'row',alignItems:'center',gap:compact?t.space.xs:t.space.sm})}>
    <View importantForAccessibility="no-hide-descendants" style={{width:preview?.items.length?42+9*(preview.items.length-1):42,height:44,justifyContent:'center',alignItems:'center'}}>
      {preview?.items.length ? preview.items.map((item,index)=><View key={item.id} style={{position:'absolute',left:index*9,zIndex:3-index,width:40,padding:METRICS.space.hair,
        backgroundColor:t.color.surfaceRaised,borderRadius:t.radius.sm,transform:[{rotate:`${index*8-8}deg`}]}}><SourceThumbnail source={item}/></View>) :
        <Ionicons name="albums-outline" size={26} color={chrome.glass.route}/>}
    </View>
    <View style={{flex:1,gap:t.space.metadataGap}}><Text style={[typeStyle(t,'tileTitle'),{color:chrome.ink}]}>Saved from your Finds</Text>
      <Text style={[typeStyle(t,'caption'),{color:chrome.muted}]}>{subtitle}</Text></View>
    <View style={{padding:compact?t.space.xxs:t.space.xs,borderRadius:t.radius.md,backgroundColor:chrome.button}}>
      <Ionicons name="chevron-forward" size={ICON.chevron} color={chrome.glass.route}/></View>
  </Pressable>;
}
