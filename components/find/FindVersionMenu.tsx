import React, {useRef, useState, useSyncExternalStore} from 'react';
import {Modal, Pressable, StyleSheet, useWindowDimensions, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {Text} from '@/components/ui/Text';
import {findVersion} from '@/src/services/findVersion';
import {FIND_HEADER} from '@/src/theme/tokens';
import {typeStyle} from '@/src/theme/typography';
import {useThemeTokens} from '@/src/theme/useThemeTokens';
import {MIN_TOUCH_TARGET} from '@/src/ui/feedA11y';

export function FindVersionMenu() {
  const t = useThemeTokens();
  const version = useSyncExternalStore(findVersion.subscribe,findVersion.current,findVersion.current);
  const anchor = useRef<View>(null);
  const {width} = useWindowDimensions();
  const [top,setTop] = useState<number|null>(null);
  const close = () => setTop(null);
  return <>
    <Pressable ref={anchor} accessibilityRole="button" accessibilityLabel={'Find video version, '+version}
      accessibilityState={{expanded:top!==null}}
      onPress={()=>anchor.current?.measureInWindow((_x,y,_w,h)=>setTop(y+h+t.space.xs))}
      style={{minHeight:MIN_TOUCH_TARGET,justifyContent:'center'}}>
      <View style={{flexDirection:'row',alignItems:'center',gap:t.space.xs,paddingHorizontal:t.space.sm,
        paddingVertical:t.space.xs,borderRadius:t.radius.md,backgroundColor:FIND_HEADER.glass,borderColor:FIND_HEADER.outline,borderWidth:1}}>
        <Text style={[typeStyle(t,'tileTitle'),{color:FIND_HEADER.text}]}>{version}</Text>
        <Ionicons name={top===null?'chevron-down':'chevron-up'} size={15} color={FIND_HEADER.accent}/>
      </View>
    </Pressable>
    <Modal visible={top!==null} transparent statusBarTranslucent animationType="fade" onRequestClose={close}>
      <Pressable accessibilityLabel="Close version menu" onPress={close} style={[StyleSheet.absoluteFill,{backgroundColor:'#110A243D'}]}/>
      <View accessibilityViewIsModal style={{position:'absolute',right:t.space.screenGutter,top:top??0,
        width:Math.min(246,width-2*t.space.screenGutter),padding:t.space.sm,backgroundColor:t.color.surface,
        borderWidth:1,borderColor:t.color.border,borderRadius:t.radius.card}}>
        <Text style={[typeStyle(t,'caption'),{padding:t.space.sm}]}>Video links</Text>
        {(['v1','v2'] as const).map(v=>{
          const active=version===v;
          return <Pressable key={v} accessibilityRole="radio" accessibilityState={{checked:active}}
            onPress={()=>{findVersion.select(v);close();}}
            style={{flexDirection:'row',alignItems:'center',minHeight:MIN_TOUCH_TARGET,paddingHorizontal:t.space.sm,
              backgroundColor:active?t.color.primarySurface:'transparent',borderRadius:t.radius.md}}>
            <Text style={[typeStyle(t,'tileTitle'),{flex:1}]}>{v==='v1'?'v1 · Original':'v2 · Refined'}</Text>
            {active&&<Ionicons name="checkmark" color={t.color.primary} size={20}/>}
          </Pressable>;
        })}
      </View>
    </Modal>
  </>;
}
