import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { TactileFilterChip } from './TactileFilterChip';
import { useThemeMode } from '@/contexts/ThemeContext';
import { Text } from '@/components/ui/Text';
import { FIND_ACTION_INK } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';

/** Compact, full-width shopping and search action for product and place cards. */
export function CardActionButton({label,icon,onPress,accessibilityLabel}:{
  label:string;icon:React.ComponentProps<typeof Ionicons>['name'];onPress:()=>void;accessibilityLabel:string;
}){
  const {tokens}=useThemeMode();
  const ink=FIND_ACTION_INK[tokens.mode];
  return <TactileFilterChip accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    onPress={event=>{event.stopPropagation();onPress();}}
    containerStyle={{width:'100%'}}
    contentStyle={{width:'100%',minHeight:44,padding:tokens.space.xs,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:tokens.space.xxs}}>
    <Ionicons accessible={false} name={icon} size={16} color={ink}/>
    <Text numberOfLines={1} style={[typeStyle(tokens,'cta'),{color:ink,flexShrink:1,textAlign:'center'}]}>{label}</Text>
  </TactileFilterChip>;
}
