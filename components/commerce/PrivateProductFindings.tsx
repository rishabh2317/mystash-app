import React,{useState} from 'react';
import {View,Pressable} from 'react-native';
import {useFocusEffect,useRouter,type Href} from 'expo-router';
import {findApi} from '@/src/services/findApi';
import type {PrivateFinding} from '@/backend/src/user-import/find/contract';
import {PrivateFindImage} from '@/components/find/PrivateFindImage';
import {FindImage} from '@/components/find/FindImage';
import {Text} from '@/components/ui/Text';
import {useThemeMode} from '@/contexts/ThemeContext';
/** Private observations never become public catalog records merely to make saving useful. */
export function PrivateProductFindings({owner}:{owner:string}){
 const [state,setState]=useState<{owner:string;rows:PrivateFinding[]}|null>(null),router=useRouter(),{tokens}=useThemeMode();
 useFocusEffect(React.useCallback(()=>{let active=true;void findApi.privateFindings().then(rows=>{if(active)setState({owner,rows});}).catch(()=>{if(active)setState(null);});return()=>{active=false;};},[owner]));
 const rows=state?.owner===owner?state.rows:[];if(!rows.length)return null;
 return <View style={{gap:8}}><Text>Saved from your Finds</Text>{rows.map(row=><Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`Open ${row.title}`} onPress={()=>router.push(`/stash/private-product/${row.id}` as Href)} style={{flexDirection:'row',gap:8,padding:8,backgroundColor:tokens.color.surfaceSubtle}}>
 {!row.imageUrl?<PrivateFindImage id={row.id} productId={row.id} savedFinding style={{width:64,height:64}}/>:<FindImage url={row.imageUrl} cacheKey={row.id} style={{width:64,height:64}}/>}<View style={{flex:1}}><Text>{row.title}</Text><Text>From your Find · Private</Text></View></Pressable>)}</View>;
}
