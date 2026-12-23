import { ICON } from '@/src/theme/controls';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { ActionButton } from '@/components/ui/ActionButton';
import { useThemeTokens } from '@/src/theme/useThemeTokens';
import { typeStyle } from '@/src/theme/typography';
import { METRICS, FIND_HEADER, FIND_TOKEN_COLORS } from '@/src/theme/tokens';
import { useFindTokenBalance } from '@/src/hooks/useFindTokenBalance';
import { TokenArtwork } from './TokenArtwork';
import { compactTokenCount, TokenAction, TokenEntries, TokenIcon, localTime, tokenCount } from './FindTokenActivity';

function duration(minutes: number) {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours && hours+'h', (rest || !hours) && rest+'m'].filter(Boolean).join(' ') || '0m';
}

export function FindTokenButton({owner}: {owner: string}) {
  const t=useThemeTokens(), insets=useSafeAreaInsets(), router=useRouter();
  const {balance,failed,refresh}=useFindTokenBalance(owner);
  const [open,setOpen]=useState(false), [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(!open)return;
    const timer=setInterval(()=>setNow(Date.now()),30000);
    return ()=>clearInterval(timer);
  },[open]);
  if(balance && !balance.enabled || !balance&&!failed)return null;
  const count=balance?.enabled ? balance.daily+balance.topup : undefined;
  const hasBalance=count!==undefined && !failed;
  const zero=hasBalance && count===0;
  const refill=balance?.enabled?balance.nextRefill:undefined;
  const remaining=refill?duration(Math.max(0,Math.ceil((Date.parse(refill)-now)/60000))):'';
  const interval=balance?.enabled?balance.refillSeconds:undefined;
  const cadence=interval && interval%3600===0 ? 'Your balance recharges every '+interval/3600+(interval===3600?' hour.':' hours.') : 'Your balance recharges automatically.';
  const {tint} = FIND_TOKEN_COLORS[t.mode];
  const close=()=>setOpen(false);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={hasBalance?tokenCount(count)+' available. View Find tokens':'View Find tokens'}
      onPress={()=>{setNow(Date.now());refresh();setOpen(true);}} style={{minHeight: MIN_TOUCH_TARGET,maxWidth:'55%',justifyContent:'center'}}>
      <View style={{flexDirection:'row',alignItems:'center',gap:t.space.xs,borderRadius:t.radius.md,
        backgroundColor:FIND_HEADER.glass,borderColor:FIND_HEADER.outline,borderWidth:1,
        paddingVertical:t.space.xs,paddingHorizontal:t.space.sm}}>
        <TokenIcon size={17} color={FIND_HEADER.text}/><Text numberOfLines={1} adjustsFontSizeToFit
          style={[typeStyle(t,'tileTitle'),{flexShrink:1,color:FIND_HEADER.text}]}>{hasBalance?compactTokenCount(count):'Tokens'}</Text>
      </View>
    </Pressable>
    <Modal visible={open} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <View style={{flex:1,justifyContent:'flex-end',paddingTop:insets.top,backgroundColor:t.overlay.scrim}}>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss Find tokens" style={StyleSheet.absoluteFill} onPress={close}/>
        <View accessibilityViewIsModal onAccessibilityEscape={close} style={{backgroundColor:t.color.surface,maxHeight:'100%',
          borderTopLeftRadius:t.radius.sheet,borderTopRightRadius:t.radius.sheet,paddingHorizontal:t.space.sheetGutter,paddingTop:t.space.sm,
          paddingBottom:Math.max(insets.bottom,t.space.md)}}>
          <View style={{width:34,height:4,borderRadius:2,alignSelf:'center',backgroundColor:t.color.divider}}/>
          <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginVertical:t.space.xs}}>
            <Text accessibilityRole="header" style={typeStyle(t,'detailTitle')}>{zero?'Out of Find tokens':'Find tokens'}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close Find tokens" onPress={close} style={{width: MIN_TOUCH_TARGET,height: MIN_TOUCH_TARGET,alignItems:'center',justifyContent:'center'}}>
              <Ionicons name="close-outline" size={ICON.toolbar} color={t.color.text}/></Pressable>
          </View>
          <ScrollView style={{flexGrow:0}} contentContainerStyle={{gap:t.space.sheetSectionGap}}>
            {!hasBalance?<ActionButton variant="quiet" label="Balance unavailable. Retry" onPress={refresh}/>:<>
              {zero&&<Text style={typeStyle(t,'bodyMuted')}>{cadence} Your next recharge is in {remaining}.</Text>}
              <View style={{flexDirection:'row',alignItems:'center',gap:t.space.xs,backgroundColor:tint,padding:t.space.sm,borderRadius:t.radius.md}}>
                <View style={{width:'21%',maxWidth:68,aspectRatio:132/86}}><TokenArtwork/></View>
                <View style={{flex:1,gap:METRICS.space.hair}}><Text style={typeStyle(t,'tileTitle')}>{tokenCount(count)} available</Text>
                  <Text style={typeStyle(t,'caption')}>{zero?'Check back at ':'Next recharge in '+remaining+' · '}{localTime(refill!)}</Text></View>
              </View>
              {zero?<TokenAction primary label="Browse My Stash" icon="arrow-forward" onPress={()=>{close();router.navigate('/(tabs)/stash');}}/>:<>
                <Text style={typeStyle(t,'bodyMuted')}>{cadence}</Text><Text style={typeStyle(t,'tileTitle')}>Recent activity</Text>
                {open&&<TokenEntries owner={owner} filter="all" preview/>}</>}
            </>}
            <TokenAction label="View all activity" icon="chevron-forward" onPress={()=>{close();router.push('/token-activity');}}/>
            <Text style={[typeStyle(t,'tileMeta'),{textAlign:'center',paddingHorizontal:t.space.sm}]}>
              Mystash is totally free, but usage is limited until we start making money
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  </>;
}
