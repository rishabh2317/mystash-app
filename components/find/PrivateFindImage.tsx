import { METRICS } from '@/src/theme/tokens';
import { ProductPhoto } from '@/components/commerce/ProductPhoto';
import React,{useState} from 'react';
import {Modal,View,StyleSheet,Pressable,type StyleProp,type ViewStyle} from 'react-native';
import {Image} from 'expo-image';
import {CardMediaFallback} from '@/components/ui/CardMediaFallback';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useAuth} from '@/contexts/AuthContext';
import {useThemeMode} from '@/contexts/ThemeContext';
import {Text} from '@/components/ui/Text';
import {ActionButton} from '@/components/ui/ActionButton';
import { CompactActionButton } from '@/components/ui/CompactActionButton';
import {typeStyle} from '@/src/theme/typography';
import {privateFindImageUrl, privateProductImageUrl} from '@/src/services/captureTransport';
export function PrivateFindImage({id,variant='thumbnail',contentFit='contain',productId,savedFinding=false,similarImage,style,fallback}:{id:string;fallback?:React.ReactNode;contentFit?:'cover'|'contain';productId?:string;similarImage?:string;savedFinding?:boolean;variant?:'original'|'thumbnail';style:StyleProp<ViewStyle>}){
  const { session } = useAuth();
  const { tokens } = useThemeMode();
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const base = process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;
  const uri = savedFinding || productId
    ? privateProductImageUrl(base, id, productId, savedFinding)
    : privateFindImageUrl(base, id, variant);
  const identity = JSON.stringify([session?.user.id, id, productId, savedFinding, variant, uri, attempt]);
  const thumbnail = variant === 'thumbnail';
  const placeholder = <CardMediaFallback icon="bag-handle-outline" />;
  const retry = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Retry private image"
      style={thumbnail ? StyleSheet.absoluteFill : {padding: METRICS.space.xs}}
      onPress={event => {
        event.stopPropagation();
        setAttempt(value => value + 1);
      }}
    >
      {thumbnail ? placeholder : <Text style={typeStyle(tokens,'caption')}>Private image unavailable · Retry</Text>}
    </Pressable>
  );
  // Without a usable URL, leave the enclosing card's navigation target active.
  const unavailable = thumbnail && !(session && (uri || similarImage)) ? placeholder : retry;
  return (
    <View style={[{backgroundColor:tokens.color.surfaceSubtle,justifyContent:'center',alignItems:'center',overflow:'hidden'},style]}>
      {session && uri && failed !== identity ? (
        <Image key={identity} source={{uri,headers:{Authorization:`Bearer ${session.access_token}`}}}
          cachePolicy="none" recyclingKey={identity} transition={0} contentFit={contentFit}
          style={StyleSheet.absoluteFill} accessible
          accessibilityLabel={thumbnail ? 'Private capture preview' : 'Your private captured image'}
          onError={() => setFailed(identity)} />
      ) : (
        <ProductPhoto identity={identity} uri={session ? similarImage ?? null : null}
          contentFit="cover" style={StyleSheet.absoluteFill} cachePolicy="none"
          accessibilityLabel="Similar item" fallback={fallback ?? unavailable} />
      )}
    </View>
  );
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
