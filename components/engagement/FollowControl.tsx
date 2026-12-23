import { PressFeedback } from '@/components/ui/PressFeedback';
import { BUTTON, discoveryFollowColors, ICON } from '@/src/theme/controls';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/ui/Text';

import { useThemeMode } from '@/contexts/ThemeContext';
import { METRICS, FIND_HEADER, PRIMARY_ACTION_COLORS } from '@/src/theme/tokens';
import { controlOpacity, resolveControlPhase } from '@/src/ui/contracts';
import { hitSlopToMinTarget } from '@/src/ui/feedA11y';

type Props = {
  isFollowing: boolean | undefined;
  pending?: boolean;
  disabled?: boolean;
  /**
   * `compact` — inline chip beside a name.
   * `micro` — quiet credit line (e.g. Collection “Curated by”).
   */
  size?: 'default' | 'compact' | 'micro';
  /**
   * Unfollowed default CTA fills with inverse text (Collection).
   * `brand` keeps the solid creator profile action.
   * `discovery` softens repeated creator cards.
   */
  emphasis?: 'default' | 'brand' | 'discovery';
  /** Stretch to parent width (public profile Follow | Share row). */
  fullWidth?: boolean;
  /** Shorter profile CTA height (LTK-style stretched row). */
  slim?: boolean;
  /** Override corner radius for default-size controls. Full-width defaults to pill. */
  radius?: 'md' | 'pill';
  /** White-on-dark styling for controls resting on media (reel overlays). */
  immersive?: boolean;
  /** @deprecated Colors come from ThemeMode tokens. */
  isLight?: boolean;
  labelOverride?: string;
  onPress: () => void;
};

export function FollowControl({
  isFollowing,
  pending = false,
  disabled = false,
  size = 'default',
  emphasis = 'default',
  fullWidth = false,
  slim = false,
  radius,
  immersive = false,
  labelOverride,
  onPress,
}: Props) {
  const { tokens } = useThemeMode();
  const [pressed, setPressed] = React.useState(false);
  const phase = resolveControlPhase({
    disabled,
    pending,
    success: isFollowing,
    pressed,
  });
  const compact = size === 'compact';
  const micro = size === 'micro';
  const inline = compact || micro;
  const height = micro ? tokens.lineHeight.caption : compact || slim ? BUTTON.compact : BUTTON.follow;
  const hit = hitSlopToMinTarget(height);
  const unknown = isFollowing === undefined && !labelOverride;
  const label = labelOverride ?? (unknown ? pending ? '…' : 'Retry' : isFollowing ? 'Following' : 'Follow');
  /** Compact / micro stay secondary; default Collection CTA fills. */
  const onAccent = !isFollowing && !labelOverride && !inline;
  const discovery = emphasis === 'discovery' && !immersive && !labelOverride && isFollowing !== undefined
    ? discoveryFollowColors(tokens, isFollowing)
    : null;
  const brand = onAccent && emphasis !== 'default';
  const restingText = immersive ? tokens.immersive.text : tokens.color.text;
  const colors = PRIMARY_ACTION_COLORS[tokens.mode];
  const accentFill = brand && immersive ? FIND_HEADER.muted : brand ? colors.fill : tokens.color.text;
  const accentLabel = brand && immersive ? FIND_HEADER.gradient[0] : brand ? colors.onFill : tokens.color.textOnAccent;
  // Keep media overlays and inline curator credits in their own contrast treatments.
  const showCheck = isFollowing === true && !labelOverride && !immersive && !micro;
  const labelColor = discovery?.ink ?? (showCheck ? colors.ink : onAccent ? accentLabel : restingText);
  const labelSize = micro
    ? tokens.fontSize.micro
    : compact || slim
      ? tokens.fontSize.caption
      : tokens.fontSize.body;
  const surface = immersive ? tokens.immersive.control : tokens.color.overlay;
  const surfaceBorder = immersive ? tokens.immersive.borderStrong : tokens.color.border;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={unknown ? pending ? 'Checking follow status' : 'Retry follow status' : label}
      accessibilityState={{ disabled, busy: pending, selected: isFollowing }}
      hitSlop={fullWidth ? { top: hit, bottom: hit } : hit}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        micro ? styles.microBtn : compact ? styles.compactBtn : styles.btn,
        fullWidth ? styles.fullWidth : null,
        slim ? styles.slimBtn : null,
        {
          minHeight: height,
          borderRadius: micro || compact
            ? tokens.radius.compact
            : radius === 'md'
              ? tokens.radius.md
              : fullWidth
                ? tokens.radius.pill
                : tokens.radius.md,
          borderWidth: tokens.stroke.hairline,
          backgroundColor: discovery?.background ?? (showCheck ? colors.tint : onAccent ? accentFill : surface),
          borderColor: onAccent || showCheck ? 'transparent' : surfaceBorder,
          opacity: controlOpacity(phase, tokens.motion.pressOpacity),
          ...(micro
            ? {
                // Taller than micro type so glyphs/descenders aren’t clipped.
                paddingHorizontal: tokens.space.xs,
                paddingBottom: 1,
              }
            : null),
        },
        showCheck && {
          paddingHorizontal: fullWidth ? tokens.space.xxs : tokens.space.xs,
        },
      ]}
    >
      <PressFeedback pressed={pressed} kind="label" style={{
        flexDirection: 'row', alignItems: 'center', gap: tokens.space.xxs, maxWidth: '100%',
      }}>
        {showCheck && <Ionicons name="checkmark" size={discovery ? ICON.metadata : ICON.compact} color={labelColor} accessible={false} />}
        <Text
            numberOfLines={showCheck ? 1 : undefined}
            adjustsFontSizeToFit={showCheck}
            minimumFontScale={showCheck ? 0.85 : undefined}
            style={[
              {
                color: labelColor,
                fontSize: labelSize,
                fontFamily: tokens.fontFamily.semibold,
                ...(showCheck ? { flexShrink: 1 } : null),
                ...(micro
                  ? {
                      lineHeight: tokens.lineHeight.caption,
                      includeFontPadding: false,
                      textAlignVertical: 'center' as const,
                    }
                  : null),
              },
            ]}
          >
            {label}
        </Text>
      </PressFeedback>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    minWidth: 110,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: METRICS.space.md,
  },
  compactBtn: {
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: METRICS.space.controlInset,
  },
  microBtn: {
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  fullWidth: {
    width: '100%',
    minWidth: 0,
  },
  slimBtn: {
    paddingHorizontal: METRICS.space.sm,
  },
});
