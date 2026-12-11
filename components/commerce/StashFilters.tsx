import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { ActionButton } from '@/components/ui/ActionButton';
import { useThemeMode } from '@/contexts/ThemeContext';
import { typeStyle } from '@/src/theme/typography';
import { stashFilterOptions } from '@/src/ui/stashFilters';
import { StashFilterBar } from './StashFilterBar';

type Props = {
  places: boolean;
  categories: {key:string; title:string}[];
  selected: string | null;
  onApply(value: string | null): void;
};

export function StashFilters({places,categories,selected,onApply}:Props) {
  const {tokens}=useThemeMode();
  const insets=useSafeAreaInsets();
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState<string|null>(null);
  const close=()=>setOpen(false);
  const label=places?'Place category':'Product category';
  const options=stashFilterOptions(categories);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Filters" accessibilityState={{expanded:open}}
      onPress={()=>{setDraft(selected);setOpen(true);}}
      style={{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center'}}>
      <View style={{width:36,height:32,borderRadius:tokens.radius.sm,alignItems:'center',justifyContent:'center',
        backgroundColor:selected?tokens.color.primarySurface:tokens.color.surfaceSubtle}}>
        <Ionicons name="filter-outline" size={19} color={selected?tokens.color.onPrimarySurface:tokens.color.text}/>
      </View>
    </Pressable>
    <Modal visible={open} transparent animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <View style={{flex:1,justifyContent:'flex-end',paddingTop:insets.top,backgroundColor:tokens.overlay.scrim}}>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss filters" style={StyleSheet.absoluteFill} onPress={close}/>
        <View accessibilityViewIsModal onAccessibilityEscape={close} style={{maxHeight:'100%',backgroundColor:tokens.color.canvasSoft,
          borderTopLeftRadius:tokens.radius.xxl,borderTopRightRadius:tokens.radius.xxl,padding:tokens.space.md,
          paddingBottom:Math.max(insets.bottom,tokens.space.md),gap:tokens.space.sm}}>
          <View style={{width:36,height:4,borderRadius:2,alignSelf:'center',backgroundColor:tokens.color.divider}}/>
          <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
            <Text accessibilityRole="header" style={typeStyle(tokens,'chromeTitle')}>Filters</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close filters" onPress={close}
              style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}>
              <Ionicons name="close-outline" size={22} color={tokens.color.text}/>
            </Pressable>
          </View>
          <ScrollView style={{flexGrow:0}} contentContainerStyle={{gap:tokens.space.sm,paddingBottom:tokens.space.sm}}>
            <Text style={typeStyle(tokens,'tileTitle')}>{label}</Text>
            <StashFilterBar wrap options={options} selected={draft} onSelect={setDraft} accessibilityLabel={label}/>
          </ScrollView>
          <ActionButton label="Show results" variant="filled" onPress={()=>{onApply(draft);close();}}/>
        </View>
      </View>
    </Modal>
  </>;
}
