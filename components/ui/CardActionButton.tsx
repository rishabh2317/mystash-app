import { BUTTON, ICON } from '@/src/theme/controls';
import { MIN_TOUCH_TARGET } from '@/src/ui/feedA11y';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View, type GestureResponderEvent, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TactileFilterChip } from './TactileFilterChip';
import { useThemeMode } from '@/contexts/ThemeContext';
import { Text } from '@/components/ui/Text';
import { FIND_ACTION_INK, FIND_ACTION_TINT, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { typeStyle } from '@/src/theme/typography';

import { merchantProviders } from '@/src/ui/merchantProviders';
import { MerchantBadgeStack } from '@/components/commerce/MerchantBadges';

/** Compact, full-width shopping and search action for product and place cards. */
export function CardActionButton({label,icon,onPress,accessibilityLabel,sources = [],disabled,footer = false,compact = false}:{
  compact?: boolean;
  footer?: boolean;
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
  const accent = PRIMARY_ACTION_COLORS[tokens.mode];
  const ink = footer ? accent.ink : FIND_ACTION_INK[tokens.mode];
  const providers = merchantProviders(sources);
  const action = {
    disabled: disabled || pending,
    accessibilityState: { busy: pending, disabled: !!disabled || pending },
    accessibilityRole: 'button' as const,
    accessibilityLabel,
    accessibilityHint: providers.length ? 'Providers: ' + providers.map(provider => provider.domain).join(', ') : undefined,
    onPress: (event: GestureResponderEvent) => {event.stopPropagation();void activate();},
  };
  const contentStyle: ViewStyle = {
    width: compact ? undefined : '100%', minHeight: MIN_TOUCH_TARGET, paddingHorizontal: tokens.space.xs,
    paddingVertical: compact ? 3 : tokens.space.xs, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: tokens.space.xxs,
  };
  const smallFooter = footer && compact;
  const leading = pending ? (
    <ActivityIndicator size="small" color={ink} />
  ) : providers.length ? (
    <MerchantBadgeStack providers={providers} compact badgeSize={smallFooter ? 17 : footer ? 22 : undefined}
      countColor={footer ? ink : undefined} />
  ) : (
    <Ionicons accessible={false} name={icon} size={smallFooter ? ICON.metadata : footer ? ICON.inline : ICON.compact} color={ink} />
  );

  if (footer) {
    const inset = compact ? tokens.space.xs : tokens.space.sm;
    return (
      <Pressable {...action} style={({ pressed }) => ({
        alignSelf: 'stretch',
        paddingHorizontal: inset,
        paddingTop: compact ? tokens.space.xxs : tokens.space.xs,
        opacity: action.disabled ? 0.55 : pressed ? tokens.motion.pressOpacity : 1,
      })}>
        <View style={{
          minHeight: BUTTON.footer,
          borderTopWidth: 1,
          borderTopColor: tokens.color.divider,
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.space.xxs,
          paddingVertical: tokens.space.xs,
        }}>
          {leading}
          <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.9}
            style={[typeStyle(tokens, compact ? 'gridCardTitle' : 'cta'),
              { color: ink, fontFamily: tokens.fontFamily.semibold, flexGrow: 1, flexShrink: 1 }]}>
            {label}
          </Text>
          <Ionicons accessible={false} name="arrow-up-outline" size={compact ? ICON.metadata : ICON.compact}
            color={ink} style={{ transform: [{ rotate: '45deg' }] }} />
        </View>
      </Pressable>
    );
  }
  const content = <>
    {leading}
    <Text numberOfLines={2} style={[typeStyle(tokens, 'cta'), {color:ink,flexShrink:1,textAlign:'center'}]}>{label}</Text>
  </>;
  return <TactileFilterChip {...action} shape="rectangle" faceTint={FIND_ACTION_TINT[tokens.mode]}
    containerStyle={compact ? {maxWidth: '100%', alignSelf: 'center'} : {width: '100%'}}
    contentStyle={contentStyle}>{content}</TactileFilterChip>;
}
