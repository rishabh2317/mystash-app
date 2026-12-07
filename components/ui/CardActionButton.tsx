import React, { useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TactileFilterChip } from './TactileFilterChip';
import { useThemeMode } from '@/contexts/ThemeContext';
import { Text } from '@/components/ui/Text';
import { FIND_ACTION_INK, FIND_ACTION_TINT } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';

import { merchantProviders } from '@/src/ui/merchantProviders';
import { MerchantBadgeStack } from '@/components/commerce/MerchantBadges';

/** Compact, full-width shopping and search action for product and place cards. */
export function CardActionButton({label,icon,onPress,accessibilityLabel,sources = [],disabled,compact = false}:{
  compact?: boolean;
  disabled?: boolean;
  sources?: readonly (string | null | undefined)[];
  label:string;icon:React.ComponentProps<typeof Ionicons>['name'];onPress:()=>void | Promise<void>;accessibilityLabel:string;
}){
  const {tokens}=useThemeMode();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  async function activate() {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const result = onPress();
      if (result) {
        setPending(true);
        await result;
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  const ink=FIND_ACTION_INK[tokens.mode];
  const providers = merchantProviders(sources);
  return <TactileFilterChip shape="rectangle" disabled={disabled || pending} accessibilityState={{ busy: pending }} faceTint={FIND_ACTION_TINT[tokens.mode]} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    accessibilityHint={providers.length ? 'Providers: ' + providers.map(provider => provider.domain).join(', ') : undefined}
    onPress={event=>{event.stopPropagation();void activate();}}
    containerStyle={compact ? { maxWidth: '100%', alignSelf: 'center' } : { width: '100%' }}
    contentStyle={{width:compact ? undefined : '100%',minHeight:44,paddingHorizontal:tokens.space.xs,paddingVertical:compact ? 3 : tokens.space.xs,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:tokens.space.xxs}}>
    {pending ? <ActivityIndicator size="small" color={ink} /> : providers.length ? <MerchantBadgeStack providers={providers} compact /> : <Ionicons accessible={false} name={icon} size={16} color={ink}/>}
    <Text numberOfLines={2} style={[typeStyle(tokens,'cta'),{color:ink,flexShrink:1,textAlign:'center'}]}>{label}</Text>
  </TactileFilterChip>;
}
