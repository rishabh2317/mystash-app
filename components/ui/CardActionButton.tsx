import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';
import { useThemeMode } from '@/contexts/ThemeContext';
import { Text } from '@/components/ui/Text';
import { FIND_CAPTURE_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';

/** Compact, full-width shopping and search action for product and place cards. */
export function CardActionButton({label,icon,onPress,accessibilityLabel}:{
  label:string;icon:React.ComponentProps<typeof Ionicons>['name'];onPress:()=>void;accessibilityLabel:string;
}){
  const {tokens}=useThemeMode();
  const palette=FIND_CAPTURE_ACTION_COLORS[tokens.mode];
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    onPress={event=>{event.stopPropagation();onPress();}}
    style={({pressed})=>({width:'100%',minHeight:44,paddingVertical:tokens.space.xs,
      paddingHorizontal:tokens.space.xs,borderRadius:tokens.radius.md,
      backgroundColor:pressed?palette.pressed:palette.surface,borderWidth:StyleSheet.hairlineWidth,borderColor:pressed?palette.pressedBorder:palette.border,flexDirection:'row',alignItems:'center',
      justifyContent:'center',gap:tokens.space.xxs,opacity:pressed?tokens.motion.pressOpacity:1})}>
    <Ionicons accessible={false} name={icon} size={16} color={palette.icon}/>
    <Text numberOfLines={1} style={[typeStyle(tokens,'cta'),{color:palette.icon,flexShrink:1,textAlign:'center'}]}>{label}</Text>
  </Pressable>;
}
