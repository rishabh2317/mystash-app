import { actionStyle, ICON, type ActionVariant } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Image, type ImageSourcePropType, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useThemeMode } from '@/contexts/ThemeContext';
import { informationCardShadow } from '@/src/theme/tokens';
import { MIN_TOUCH_TARGET, hitSlopToMinTarget } from '@/src/ui/feedA11y';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { typeStyle } from '@/src/theme/typography';

export type ActionButtonVariant = ActionVariant;
export type ActionButtonSize = 'default' | 'compact';

type Props = {
  label: string;
  onPress: () => void;
  /** `primary` is the one obvious action per group; `quiet` is text-weight. */
  variant?: ActionButtonVariant;
  /** `compact` is identity-row density; default geometry is unchanged. */
  size?: ActionButtonSize;
  /** Override corner radius. Compact defaults to pill; default size uses the button radius. */
  radius?: 'md' | 'pill';
  leadingImage?: ImageSourcePropType;
  leadingIcon?: React.ComponentProps<typeof Ionicons>['name'];
  /** Trailing affordance for actions that open a destination or sheet. */
  trailingIcon?: React.ComponentProps<typeof Ionicons>['name'];
  /** Optional larger touch target for accessible screen actions. */
  minTouchHeight?: number;
  /** Let longer accessible labels wrap without changing existing compact controls. */
  wrapLabel?: boolean;
  pending?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  hitSlop?: React.ComponentProps<typeof Pressable>['hitSlop'];
};

export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  size = 'default',
  radius,
  leadingImage,
  leadingIcon,
  trailingIcon,
  minTouchHeight,
  wrapLabel = false,
  pending = false,
  disabled = false,
  accessibilityLabel,
  hitSlop,
}: Props) {
  const { tokens } = useThemeMode();
  const [pressed, setPressed] = useState(false);
  const phase = resolveControlPhase({ pressed, pending, disabled });

  const isCompact = size === 'compact';
  const appearance = actionStyle(tokens, variant, isCompact, MIN_TOUCH_TARGET, minTouchHeight, radius);
  const iconSize = isCompact ? ICON.compact : ICON.inline;
  const fg = appearance.ink;
  const horizontal = isCompact ? tokens.space.sm : tokens.space.md;
  const gap = isCompact ? tokens.space.xxs + 2 : tokens.space.iconLabelGap;
  const extraHit = hitSlopToMinTarget(appearance.style.minHeight);

  return (
    <Pressable
      onPress={onPress}
      hitSlop={hitSlop ?? (extraHit ? { top: extraHit, bottom: extraHit } : undefined)}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={disabled || pending}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || pending, busy: pending }}
      style={[
        styles.button,
        {
          paddingVertical: isCompact ? tokens.space.xxs : tokens.space.xs,
          // Reserve both sides of a centered label when the arrow is absolutely positioned.
          paddingHorizontal: horizontal + (trailingIcon ? iconSize + gap : 0),
          ...appearance.style,
          opacity: controlOpacity(phase, tokens.motion.pressOpacity),
          ...(appearance.solid ? informationCardShadow(tokens) : null),
        },
      ]}
    >
      <View style={[styles.inner, { gap }]}>
        {pending ? <ActivityIndicator size="small" color={fg} /> : null}
        {!pending && leadingImage ? (
          <Image source={leadingImage} accessible={false} resizeMode="contain" style={{ width: 20, height: 20 }} />
        ) : !pending && leadingIcon ? (
          <Ionicons accessible={false} name={leadingIcon} size={iconSize} color={fg} />
        ) : null}
        <Text
          style={[
            typeStyle(tokens, isCompact ? 'cta' : 'buttonLabel'),
            {
              color: fg,
              letterSpacing: isCompact ? 0.2 : 0,
              flexShrink: 1, textAlign: 'center',
            },
          ]}
          adjustsFontSizeToFit={!wrapLabel}
          minimumFontScale={0.85}
          numberOfLines={wrapLabel ? undefined : 1}
        >
          {label}
        </Text>
      </View>
      {trailingIcon ? (
        <Ionicons
          accessible={false} name={trailingIcon}
          size={iconSize}
          color={fg}
          style={[styles.trailing, { right: horizontal }]}
        />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trailing: {
    position: 'absolute',
  },
});
