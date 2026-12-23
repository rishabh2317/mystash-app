import { CHROME } from '@/src/theme/palettes';
import { METRICS, surfaceShadow } from '@/src/theme/tokens';
import { PUBLIC_STASH_NOTICE } from '@/src/public-stash/privacy';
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
  if(!publication.published&&kind==='place'&&!publication.itemId){Alert.alert('Public Stash','This place can be published once it has been identified.');return;}
  if(!publication.published&&owner.settings?.visibility==='private')Alert.alert('Publish to Public Stash?',PUBLIC_STASH_NOTICE,[{text:'Cancel',style:'cancel'},{text:'Enable Public and publish',onPress:()=>void apply(true)}]);
  else void apply();
 };
 const published = publication.published;
 const label = published ? 'Remove from Public Stash' : 'Publish to Public Stash';
 return <View pointerEvents="box-none" style={{position:'absolute',top:0,left:6,alignItems:'flex-start'}}>
   <OverflowMenu disabled={busy} accessibilityLabel={published ? 'Public, publication options' : 'Private, publication options'}
     trigger={<View style={{flexDirection:'row',alignItems:'center',gap:METRICS.space.badgeInset,paddingHorizontal:7,paddingVertical:METRICS.space.badgeInset,
       borderRadius:tokens.radius.pill,backgroundColor:published ? CHROME[tokens.mode].publicBadge : tokens.color.canvas,
       ...surfaceShadow(tokens, 'card')}}>
       <Ionicons accessible={false} name={published?'globe-outline':'lock-closed-outline'} size={12} color={tokens.color.text}/>
       <Text style={[typeStyle(tokens,'caption'),{fontSize:tokens.fontSize.micro,color:tokens.color.text,fontFamily:tokens.fontFamily.medium}]}>
         {published?'Public':'Private'}
       </Text>
     </View>}
     items={[{id:'publication',label,icon:published?'eye-off-outline':'globe-outline',destructive:published,onPress:act}]}/>
 </View>;
}
export { PublicStashControls } from './PublicStashManagement';
