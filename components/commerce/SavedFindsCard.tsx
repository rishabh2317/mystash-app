import {Ionicons} from '@expo/vector-icons';
import {useFocusEffect} from 'expo-router';
import React,{useCallback,useState} from 'react';
import {Pressable,View} from 'react-native';
import {Text} from '@/components/ui/Text';
import {useThemeMode} from '@/contexts/ThemeContext';
import {findApi} from '@/src/services/findApi';
import {typeStyle} from '@/src/theme/typography';
import {savedFindSource,type SavedSourceTile} from '@/src/ui/savedFindSource';
import {SourceThumbnail} from './StashSourceCard';

export function SavedFindsCard({owner,revision,onOpen}:{owner:string;revision:string;onOpen():void}) {
  const {tokens:t}=useThemeMode();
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
    style={({pressed})=>({backgroundColor:pressed?t.immersive.borderStrong:t.immersive.divider,
      borderColor:t.immersive.borderStrong,borderWidth:t.stroke.thin,borderRadius:t.radius.xl,
      marginHorizontal:t.space.md,padding:t.space.sm,minHeight:68,flexDirection:'row',alignItems:'center',gap:t.space.sm})}>
    <View importantForAccessibility="no-hide-descendants" style={{width:preview?.items.length?42+9*(preview.items.length-1):42,height:44,justifyContent:'center',alignItems:'center'}}>
      {preview?.items.length ? preview.items.map((item,index)=><View key={item.id} style={{position:'absolute',left:index*9,zIndex:3-index,width:40,padding:2,
        backgroundColor:t.color.surfaceRaised,borderRadius:t.radius.sm,transform:[{rotate:`${index*8-8}deg`}]}}><SourceThumbnail source={item}/></View>) :
        <Ionicons name="albums-outline" size={26} color={t.immersive.iconMuted}/>}
    </View>
    <View style={{flex:1,gap:t.space.xxs}}><Text style={[typeStyle(t,'tileTitle'),{color:t.immersive.text}]}>Saved from your Finds</Text>
      <Text style={[typeStyle(t,'caption'),{color:t.immersive.textMuted}]}>{subtitle}</Text></View>
    <View style={{padding:t.space.xs,borderRadius:t.radius.md,backgroundColor:t.immersive.border}}>
      <Ionicons name="chevron-forward" size={16} color={t.immersive.icon}/></View>
  </Pressable>;
}
