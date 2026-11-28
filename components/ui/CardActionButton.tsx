import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';
import { useThemeMode } from '@/contexts/ThemeContext';
import { Text } from '@/components/ui/Text';
import { typeStyle } from '@/src/theme/typography';

/** Compact, full-width shopping and search action for product and place cards. */
export function CardActionButton({label,icon,onPress,accessibilityLabel}:{
  label:string;icon:React.ComponentProps<typeof Ionicons>['name'];onPress:()=>void;accessibilityLabel:string;
}){
  const {tokens}=useThemeMode();
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    onPress={event=>{event.stopPropagation();onPress();}}
    style={({pressed})=>({width:'100%',minHeight:44,paddingVertical:tokens.space.xs,
      paddingHorizontal:tokens.space.xs,borderRadius:tokens.radius.md,
      backgroundColor:tokens.color.primarySurface,borderWidth:StyleSheet.hairlineWidth,borderColor:tokens.color.border,flexDirection:'row',alignItems:'center',
      justifyContent:'center',gap:tokens.space.xxs,opacity:pressed?tokens.motion.pressOpacity:1})}>
    <Ionicons accessible={false} name={icon} size={16} color={tokens.color.onPrimarySurface}/>
    <Text numberOfLines={1} style={[typeStyle(tokens,'cta'),{color:tokens.color.onPrimarySurface,flexShrink:1,textAlign:'center'}]}>{label}</Text>
  </Pressable>;
}
