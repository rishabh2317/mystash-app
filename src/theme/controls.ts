import { PRIMARY_ACTION_COLORS, type ThemeTokens } from './tokens';

/** Visual metrics. Compact faces have separate, larger touch targets. */
export const BUTTON = {
  touchTarget: 48,
  primary: 48,
  secondary: 44,
  compact: 32,
  follow: 36,
  filter: 36,
  footer: 48,
  dockCompact: 56,
  dock: 64,
} as const;

export const ICON = {
  metadata: 14,
  chevron: 16,
  compact: 16,
  inline: 18,
  card: 20,
  toolbar: 22,
  navigation: 24,
  reaction: 24,
  heart: 26,
  empty: 32,
  hero: 48,
} as const;

export function discoveryFollowColors(tokens: ThemeTokens, following: boolean) {
  const palette = PRIMARY_ACTION_COLORS[tokens.mode];
  return following
    ? { background: tokens.mode === 'nebula' ? tokens.color.overlay : tokens.color.surfaceSubtle,
        ink: tokens.color.textMuted }
    : { background: palette.tint, ink: palette.ink };
}

// Keep the existing filled and outlinePrimary call sites and their width contracts.
export type ActionVariant = 'primary' | 'filled' | 'secondary' | 'quiet' | 'outlinePrimary' | 'destructive';

function actionAppearance(tokens: ThemeTokens, variant: ActionVariant) {
  const palette = PRIMARY_ACTION_COLORS[tokens.mode];
  switch (variant) {
    case 'primary':
    case 'filled':
      return { background: palette.fill, ink: palette.onFill, solid: true };
    case 'destructive':
      return { background: tokens.color.dangerFill, ink: tokens.color.dangerOn, solid: true };
    case 'secondary':
      return { background: palette.tint, ink: palette.ink, solid: false };
    case 'outlinePrimary':
    case 'quiet':
      return { background: 'transparent', ink: palette.ink, solid: false };
  }
}

export function actionStyle(tokens: ThemeTokens, variant: ActionVariant, compact: boolean,
  target: number, requestedHeight = 0, radius?: 'md' | 'pill') {
  const appearance = actionAppearance(tokens, variant);
  const outlined = variant === 'outlinePrimary';
  const height = compact ? BUTTON.compact : Math.max(target,
    appearance.solid ? BUTTON.primary : BUTTON.secondary);
  return {
    ink: appearance.ink,
    solid: appearance.solid,
    style: {
      minHeight: Math.max(requestedHeight, height),
      width: compact || variant === 'filled' || outlined ? '100%' as const : undefined,
      borderRadius: radius ? tokens.radius[radius] : compact ? tokens.radius.pill
        : appearance.solid ? tokens.radius.button : tokens.radius.compact,
      backgroundColor: appearance.background,
      borderWidth: outlined ? tokens.stroke.thin : 0,
      borderColor: outlined ? appearance.ink : 'transparent',
    },
  };
}

export const PRESS_MOTION = {
  icon: 0.89,
  label: 0.96,
  downMs: 85,
  releaseMs: 165,
  tabWidth: 1.14,
  tabHeight: 1.07,
} as const;
