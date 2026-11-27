import React,{useEffect,useState} from 'react';
import {ScrollView,View,Linking} from 'react-native';
import {useLocalSearchParams,useRouter} from 'expo-router';
import {useAuth} from '@/contexts/AuthContext';
import {findApi} from '@/src/services/findApi';
import type {PrivateFinding} from '@/backend/src/user-import/find/contract';
import {PrivateFindImage} from '@/components/find/PrivateFindImage';
import {Text} from '@/components/ui/Text';
import {ActionButton} from '@/components/ui/ActionButton';
export default function PrivateProductDetail(){
 const {productId}=useLocalSearchParams<{productId:string}>(),{user}=useAuth(),router=useRouter();
 const [state,setState]=useState<{owner:string;item:PrivateFinding}|null>(null),[error,setError]=useState(false);
 useEffect(()=>{let alive=true;if(user)void findApi.privateFindings().then(rows=>{const item=rows.find(r=>r.id===productId);if(alive){if(item)setState({owner:user.id,item});else setError(true);}}).catch(()=>{if(alive)setError(true);});return()=>{alive=false;};},[user?.id,productId]);
 const item=state && state.owner===user?.id?state.item:null;
 return <ScrollView contentContainerStyle={{padding:20,gap:12}}><ActionButton label="Back" onPress={()=>router.back()} />{item?<>
 <PrivateFindImage id={item.id} productId={item.id} savedFinding style={{width:'100%',aspectRatio:1}}/>
 <Text>{item.title}</Text><Text>{item.brand}</Text><Text>Saved from your Find · Private</Text>
 {item.observation?.attributes.map((a,i)=><View key={i}><Text>{a.attribute.replace(/_/g,' ')}: {a.value}</Text></View>)}
 <ActionButton label="Search shopping options" onPress={()=>{void findApi.findingShopping(item.id).then(r=>Linking.openURL(r.url)).catch(()=>setError(true));}}/>
 <ActionButton label="Remove from My Stash" onPress={()=>{void findApi.removeFinding(item.id).then(()=>router.back()).catch(()=>setError(true));}}/>
 </>:<Text>{error?'This saved finding is unavailable.':'Loading your saved finding…'}</Text>}</ScrollView>;
}
