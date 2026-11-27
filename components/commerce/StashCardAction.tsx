import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable } from 'react-native';
import { useThemeMode } from '@/contexts/ThemeContext';
import { Text } from '@/components/ui/Text';
import { typeStyle } from '@/src/theme/typography';

/** The shared, full-width action on My Stash product and place cards. */
export function StashCardAction({label,icon,onPress,accessibilityLabel}:{
  label:string;icon:React.ComponentProps<typeof Ionicons>['name'];onPress:()=>void;accessibilityLabel:string;
}){
  const {tokens}=useThemeMode();
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    onPress={event=>{event.stopPropagation();onPress();}}
    style={({pressed})=>({width:'100%',minHeight:48,paddingVertical:tokens.space.xs,
      paddingHorizontal:tokens.space.sm,borderRadius:tokens.radius.lg,
      backgroundColor:tokens.color.primary,flexDirection:'row',alignItems:'center',
      justifyContent:'center',gap:tokens.space.xs,opacity:pressed?tokens.motion.pressOpacity:1})}>
    <Ionicons accessible={false} name={icon} size={22} color={tokens.color.onPrimary}/>
    <Text style={[typeStyle(tokens,'cta'),{color:tokens.color.onPrimary,flexShrink:1,textAlign:'center'}]}>{label}</Text>
  </Pressable>;
}
