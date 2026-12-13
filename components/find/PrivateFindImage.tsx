import React,{useState} from 'react';
import {Modal,View,StyleSheet,Pressable,type StyleProp,type ViewStyle} from 'react-native';
import {Image} from 'expo-image';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useAuth} from '@/contexts/AuthContext';
import {useThemeMode} from '@/contexts/ThemeContext';
import {Text} from '@/components/ui/Text';
import {ActionButton} from '@/components/ui/ActionButton';
import { CompactActionButton } from '@/components/ui/CompactActionButton';
import {typeStyle} from '@/src/theme/typography';
import {privateFindImageUrl} from '@/src/services/captureTransport';
export function PrivateFindImage({id,variant='thumbnail',showShareLabel=true,productId,savedFinding=false,similarImage,style}:{id:string;showShareLabel?:boolean;productId?:string;similarImage?:string;savedFinding?:boolean;variant?:'original'|'thumbnail';style:StyleProp<ViewStyle>}){
  const {session}=useAuth(),{tokens}=useThemeMode();const [failed,setFailed]=useState<string|null>(null);
  const [loaded,setLoaded]=useState<string|null>(null),[failedSimilar,setFailedSimilar]=useState<string|null>(null);
  const identity=`${session?.user.id}:${id}:${productId??variant}`,base=process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;
  const uri=savedFinding?`${base}/finds/private-products/${encodeURIComponent(productId??id)}/image`:productId?`${base}/finds/${encodeURIComponent(id)}/products/${encodeURIComponent(productId)}/image`:privateFindImageUrl(base,id,variant);
  return <View style={[{backgroundColor:tokens.color.surfaceSubtle,justifyContent:'center',alignItems:'center'},style]}>
    {variant==='thumbnail' && session && failed!==identity?<Ionicons name="bag-handle-outline" size={26} color={tokens.color.textMuted}/>:null}
    {session&&uri&&failed!==identity?<><Image key={identity} source={{uri,headers:{Authorization:`Bearer ${session.access_token}`}}} cachePolicy="none" recyclingKey={identity} transition={0} contentFit="contain" style={StyleSheet.absoluteFill} accessible accessibilityLabel={variant==='original'?'Your private captured image':'Private capture preview'} onLoad={showShareLabel ? ()=>setLoaded(identity) : undefined} onError={()=>setFailed(identity)}/>
      {showShareLabel && variant==='thumbnail' && loaded===identity?<Text style={{position:'absolute',bottom:0,backgroundColor:'#202020',color:'white',fontSize:10}}>From your share</Text>:null}</>
      : session && similarImage && failedSimilar!==similarImage ? <><Image source={{uri:similarImage}} contentFit="cover" style={StyleSheet.absoluteFill}
        cachePolicy="none" accessibilityLabel="Similar item" onError={()=>setFailedSimilar(similarImage)}/>
        <Text style={{position:'absolute',bottom:0,backgroundColor:'#202020',color:'white',fontSize:10}}>Similar item</Text></>
      :<Pressable accessibilityRole="button" accessibilityLabel="Retry private image" onPress={()=>setFailed(null)} style={{padding:8}}>{variant==='thumbnail'?<Ionicons name="bag-handle-outline" size={26} color={tokens.color.textMuted} accessibilityLabel="Product illustration"/>:<Text style={typeStyle(tokens,'caption')}>Private image unavailable · Retry</Text>}</Pressable>}
  </View>;
}
export function PrivateFindPreview({id,compact=false,children}:{id:string;compact?:boolean;children?:React.ReactNode}){
  const [open,setOpen]=useState(false),{tokens}=useThemeMode();
  return <View style={{gap:tokens.space.sm, flexDirection:compact?'row':'column',alignItems:compact?'flex-start':undefined}}><PrivateFindImage id={id} style={{width:compact?96:'100%',height:compact?96:undefined,aspectRatio:compact?undefined:1.5,borderRadius:tokens.radius.md,overflow:'hidden'}}/>
    <View style={{flex:compact?1:undefined,minWidth:0,alignItems:compact?'flex-start':undefined}}>
      {children}
      <CompactActionButton label="View original" accessibilityLabel="View original image" onPress={() => setOpen(true)} />
    </View>
    {open && <PrivateOriginalModal id={id} onClose={()=>setOpen(false)}/>}
  </View>;
}

export function PrivateOriginalModal({id,onClose}:{id:string;onClose:()=>void}) {
  const {user}=useAuth(), {tokens}=useThemeMode(), insets=useSafeAreaInsets();
  return <Modal visible={!!user} animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <View accessibilityViewIsModal style={{flex:1,paddingTop:insets.top,paddingBottom:insets.bottom,paddingLeft:insets.left+tokens.space.md,paddingRight:insets.right+tokens.space.md,backgroundColor:tokens.color.canvasSoft,gap:tokens.space.md}}>
        <ActionButton label="Close image" minTouchHeight={48} onPress={onClose}/><PrivateFindImage id={id} variant="original" style={{flex:1}}/>
      </View>
    </Modal>;
}
