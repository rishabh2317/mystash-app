import {Ionicons} from '@expo/vector-icons';
import React,{useState} from 'react';
import { View } from 'react-native';
import { appAlerts as Alert } from '@/src/ui/appAlert';
import {Text} from '@/components/ui/Text';
import {OverflowMenu} from '@/components/chrome/OverflowMenu';
import {useThemeMode} from '@/contexts/ThemeContext';
import {typeStyle} from '@/src/theme/typography';
import type {Publication} from '@/src/services/publicStashApi';
import type {PublicStashOwner} from '@/src/public-stash/usePublicStashOwner';
export function PublicationMenu({owner,publication,kind}:{owner:PublicStashOwner;publication:Publication|undefined;kind:'product'|'place'}){
 const {tokens}=useThemeMode();
 const [busy,setBusy]=useState(false);if(!owner.enabled||!publication)return null;
 const apply=async(enablePublic=false)=>{setBusy(true);try{await owner.mutate(`/public-stashes/me/${kind==='product'?'products':'places'}/${publication.membershipId}/publication`,{published:!publication.published,expectedVersion:publication.version,enablePublic});}catch(e){Alert.alert('Public Stash',e instanceof Error?e.message:'Couldn’t change publication.');}finally{setBusy(false);}};
 const act=()=>{
  if(busy)return;
  if(kind==='place'&&!publication.itemId){Alert.alert('Public Stash','This place can be published once it has been identified.');return;}
  if(!publication.published&&owner.settings?.visibility==='private')Alert.alert('Publish to Public Stash?','Anyone with your link can view items you publish. Your other saves stay private.',[{text:'Cancel',style:'cancel'},{text:'Enable Public and publish',onPress:()=>void apply(true)}]);
  else void apply();
 };
 return <View pointerEvents="box-none" style={{position:'absolute',top:8,left:8,right:8,flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between'}}>
  {publication.published?<View accessibilityLabel={owner.settings?.visibility==='private'?'Published selection, hidden while Private':'Published to Public Stash'}
    style={{flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:8,paddingVertical:5,borderRadius:tokens.radius.pill,backgroundColor:tokens.color.primarySurface,flexShrink:1}}>
    <Ionicons accessible={false} name="globe-outline" size={14} color={tokens.color.onPrimarySurface}/>
    <Text style={[typeStyle(tokens,'caption'),{color:tokens.color.onPrimarySurface,fontFamily:tokens.fontFamily.semibold}]} numberOfLines={1}>Published</Text>
  </View>:<View/>}
  <View style={{backgroundColor:tokens.color.canvas,borderRadius:tokens.radius.pill,marginLeft:4}}>
    <OverflowMenu size={32} accessibilityLabel="Publication actions" items={[{id:'publication',label:busy?'Updating…':publication.published?'Unpublish':'Publish to Public Stash',icon:publication.published?'eye-off-outline':'globe-outline',onPress:act}]}/>
  </View>
 </View>;
}
export { PublicStashControls } from './PublicStashManagement';
