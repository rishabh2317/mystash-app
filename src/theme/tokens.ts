import { APP_FONT } from '@/src/theme/appFont';

/**
 * Mystash semantic design tokens (UX-B.1).
 * Titanium / Nebula are the only theme modes. Values match the current app
 * so wiring the system does not redesign Home or restyle screens from scratch.
 *
 * Type: Inter (LTK-adjacent geometric sans) — sizes/lineHeights tuned to the
 * editorial reference rhythm (quiet section titles, calm muted body).
 */

export type ThemeModeName = 'titanium' | 'nebula';
export const DEFAULT_THEME_MODE: ThemeModeName = 'titanium';

/**
 * Outline-card border experiment (token-level only — flip to compare A/B/C).
 * A ultraSubtle · B refined (baseline) · C crisp
 */
export type OutlineBorderVariant = 'ultraSubtle' | 'refined' | 'crisp';

/** Dev switch — change this one constant to compare border treatments app-wide. */
export const OUTLINE_BORDER_VARIANT: OutlineBorderVariant = 'crisp';

/**
 * Card-surface experiment (token-level only — flip to compare).
 * `outline` = transparent fill, canvas unchanged (prior system).
 * `raised` = opaque card sit on a slightly recessed canvas.
 */
export type CardSurfaceVariant = 'outline' | 'raised';

/** Dev switch — change this one constant to revert the card-surface experiment. */
export const CARD_SURFACE_VARIANT: CardSurfaceVariant = 'raised';

/**
 * Nested semantic aliases for the outline-card language.
 * `surface.outlineCard` is the card fill (`transparent` in `outline`,
 * opaque in `raised`). Apply via `outlineCardChrome()`, not as a page fill.
 */
export type ThemeSemanticTokens = {
  surface: {
    canvas: string;
    /** Card shell fill — use via `outlineCardChrome()`, not as a page fill. */
    outlineCard: string;
  };
  border: {
    subtle: string;
    strong: string;
  };
  text: {
    primary: string;
    secondary: string;
  };
  accent: string;
};

export type ThemeColorTokens = {
  text: string;
  textMuted: string;
  textOnAccent: string;
  canvas: string;
  canvasEnd: string;
  /** Profile / Bag / Analytics washes (existing). */
  canvasSoft: string;
  canvasSoftEnd: string;
  surface: string;
  surfaceRaised: string;
  /** Recessed surface for rows/tiles nested inside a `surface` card. */
  surfaceSubtle: string;
  /**
   * Information-card shell fill. Prefer `outlineCardChrome()` for card chrome.
   * `outline` experiment: transparent. `raised` experiment: opaque vs canvas.
   */
  outlineCard: string;
  /** Quiet card/chrome border; tracks `OUTLINE_BORDER_VARIANT`. */
  border: string;
  borderStrong: string;
  /** Hairline separator inside a surface (quieter than `border`). */
  divider: string;
  overlay: string;
  overlayPressed: string;
  /** Brand ink for text and icons on the current canvas. */
  primary: string;
  /** Solid primary action background, paired with onPrimary. */
  primaryFill: string;
  onPrimary: string;
  /** Tinted primary container for prominent-but-calm CTAs and selected states. */
  primarySurface: string;
  /** Content laid on top of a `primarySurface` fill. */
  onPrimarySurface: string;
  /** Mode-specific accent. Screens still on the pre-redesign palette use this. */
  accent: string;
  /** Existing Buy CTA (titanium sky / nebula violet). */
  cta: string;
  success: string;
  successOn: string;
  warning: string;
  danger: string;
  /** Content laid on a `danger` fill (badges, destructive chips). */
  dangerOn: string;
  tabBar: string;
  tabInactive: string;
  icon: string;
};

/**
 * Immersive surfaces — chrome and content that sit directly on top of media
 * (reel stages, video embeds, full-bleed imagery).
 *
 * These are intentionally mode-invariant: the media underneath is always dark,
 * so the treatment must not flip with ThemeMode. They are semantic tokens, not
 * a second palette: use them only for UI laid over media.
 */
export type ThemeImmersiveTokens = {
  /** Opaque backdrop behind third-party video embeds / media stages. */
  stage: string;
  /** Opaque immersive chrome surface (tab bar, bottom dock). */
  surface: string;
  /** Translucent card floating over media. */
  surfaceRaised: string;
  /** Translucent chip / secondary card over media. */
  surfaceSubtle: string;
  /** Icon-control backdrop over media. */
  control: string;
  /** Icon-control backdrop where the media behind is unknown/bright. */
  controlStrong: string;
  /** Centred affordance scrim (play / pause). */
  scrim: string;
  text: string;
  textMuted: string;
  /** Shadow behind text laid directly on media. */
  textShadow: string;
  icon: string;
  iconMuted: string;
  border: string;
  borderStrong: string;
  /** Hairline between immersive chrome and media. */
  divider: string;
  /** Avatar / thumbnail ring over media. */
  ring: string;
  /** Inactive tab tint on the immersive tab bar. */
  tabInactive: string;
};

export type ThemeTokens = {
  mode: ThemeModeName;
  color: ThemeColorTokens;
  /** Outline-card / text / accent aliases — prefer for information cards. */
  semantic: ThemeSemanticTokens;
  immersive: ThemeImmersiveTokens;
  fontSize: {
    micro: number;
    caption: number;
    /** Dense label (product shelf name/price). */
    label: number;
    body: number;
    bodyStrong: number;
    title: number;
    section: number;
    display: number;
    /** Editorial page title (Collection / Product headline). */
    headline: number;
  };
  /** Paired with `fontSize`; same keys so a type step is chosen once. */
  lineHeight: {
    micro: number;
    caption: number;
    label: number;
    body: number;
    bodyStrong: number;
    title: number;
    section: number;
    display: number;
    headline: number;
  };
  fontWeight: {
    regular: '400';
    semibold: '600';
    bold: '700';
    extraBold: '800';
  };
  /** Loaded Inter faces — prefer these over raw fontWeight on Android. */
  fontFamily: {
    regular: string;
    medium: string;
    semibold: string;
    bold: string;
    extraBold: string;
  };
  space: {
    sectionGap: number;
    xxs: number;
    xs: number;
    sm: number;
    md: number;
    lg: number;
    xl: number;
    xxl: number;
  };
  radius: {
    sm: number;
    md: number;
    lg: number;
    xl: number;
    /** Docks / sheets pinned to an edge. */
    xxl: number;
    pill: number;
  };
  stroke: {
    hairline: number;
    thin: number;
    /** Selection / emphasis ring. */
    strong: number;
  };
  elevation: {
    none: number;
    card: number;
  };
  overlay: {
    scrim: string;
    sheetMaxHeightRatio: number;
  };
  motion: {
    pressOpacity: number;
    themeMs: number;
    addToBagSuccessMs: number;
    thumbnailFadeMs: number;
    thumbnailFadeReducedMs: number;
  };
};

const SHARED_TYPE = {
  fontSize: {
    micro: 11,
    caption: 13,
    label: 13,
    body: 15,
    bodyStrong: 15,
    title: 16,
    section: 14,
    display: 20,
    headline: 22,
  },
  lineHeight: {
    micro: 14,
    caption: 18,
    label: 18,
    body: 22,
    bodyStrong: 22,
    title: 22,
    section: 20,
    display: 26,
    headline: 28,
  },
  fontWeight: {
    regular: '400' as const,
    semibold: '600' as const,
    bold: '700' as const,
    extraBold: '800' as const,
  },
  fontFamily: {
    regular: APP_FONT.regular,
    medium: APP_FONT.medium,
    semibold: APP_FONT.semibold,
    bold: APP_FONT.bold,
    extraBold: APP_FONT.extraBold,
  },
  space: {
    sectionGap: 12,
    xxs: 4,
    xs: 8,
    sm: 12,
    md: 16,
    lg: 24,
    xl: 32,
    xxl: 48,
  },
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 16,
    xxl: 22,
    pill: 999,
  },
  stroke: {
    hairline: 1,
    thin: 1,
    strong: 2,
  },
  elevation: {
    none: 0,
    /** Information cards are outline-only — no drop shadow. */
    card: 0,
  },
  overlay: {
    scrim: 'rgba(0,0,0,0.45)',
    sheetMaxHeightRatio: 0.9,
  },
  motion: {
    pressOpacity: 0.88,
    themeMs: 300,
    addToBagSuccessMs: 1800,
    thumbnailFadeMs: 300,
    thumbnailFadeReducedMs: 80,
  },
};

const PRIMARY = '#492B78';
const DEEP_VIOLET = '#1D152B';
const ON_PRIMARY = '#FFFFFF';

/**
 * Outline border A/B/C per mode. Refined matches the prior Mystash quiet border.
 * Ultra = almost invisible hairline; Crisp = clearly visible but still thin.
 */
const OUTLINE_BORDER: Record<ThemeModeName, Record<OutlineBorderVariant, string>> = {
  titanium: {
    ultraSubtle: 'rgba(0,0,0,0.04)',
    refined: 'rgba(0,0,0,0.08)',
    crisp: 'rgba(0,0,0,0.14)',
  },
  nebula: {
    ultraSubtle: 'rgba(255,255,255,0.06)',
    refined: 'rgba(255,255,255,0.10)',
    crisp: 'rgba(255,255,255,0.16)',
  },
};

/* =========================================================
   MYSTASH LIGHT THEME EXPERIMENT
   Edit only these values to test alternate palettes.
   Do not scatter experiment colors through the token file.
   Card shadows apply only to the opaque raised-card variant.
   ========================================================= */
export const TITANIUM_EXPERIMENT = {
  canvas: '#FFFFFF',
  canvasEnd: '#FFFFFF',
  canvasSoft: '#FFFFFF',
  canvasSoftEnd: '#FFFFFF',

  card: '#FFFFFF',

  primary: PRIMARY,
  onPrimary: '#FFFFFF',
  primarySurface: '#F3F4F6',
  onPrimarySurface: '#000000',
  accent: '#000000',

  /** Matches Titanium crisp hairline — edit here without changing Nebula. */
  cardBorder: 'rgba(0,0,0,0.08)',
  /** Soft information-card lift on Titanium, independent of card fill. */
  cardShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.035,
    shadowRadius: 4,
    elevation: 1,
  },
  /** Keep filled-button chrome on its previous path and values. */
  buttonShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
} as const;

function buildSemantic(color: ThemeColorTokens): ThemeSemanticTokens {
  return {
    surface: {
      canvas: color.canvas,
      outlineCard: color.outlineCard,
    },
    border: {
      subtle: color.border,
      strong: color.borderStrong,
    },
    text: {
      primary: color.text,
      secondary: color.textMuted,
    },
    accent: color.primary,
  };
}

/**
 * Mode-invariant on-media treatment (see ThemeImmersiveTokens). Exported so
 * static StyleSheet.create entries can consume the same tokens as inline
 * styles without reaching for raw colour literals.
 */
export const IMMERSIVE_TOKENS: ThemeImmersiveTokens = {
  stage: '#000000',
  surface: '#05070A',
  surfaceRaised: 'rgba(18,18,18,0.72)',
  surfaceSubtle: 'rgba(18,18,18,0.65)',
  control: 'rgba(0,0,0,0.38)',
  controlStrong: 'rgba(0,0,0,0.45)',
  scrim: 'rgba(0,0,0,0.28)',
  text: '#FFFFFF',
  textMuted: 'rgba(255,255,255,0.75)',
  textShadow: 'rgba(0,0,0,0.55)',
  icon: '#FFFFFF',
  iconMuted: 'rgba(255,255,255,0.85)',
  border: 'rgba(255,255,255,0.12)',
  borderStrong: 'rgba(255,255,255,0.18)',
  divider: 'rgba(255,255,255,0.08)',
  ring: 'rgba(255,255,255,0.35)',
  tabInactive: 'rgba(248,250,252,0.55)',
};

/** Bottom-up legibility scrim for content laid over media. */
const MEDIA_SCRIM_COLORS = ['transparent', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.82)'] as const;
const MEDIA_SCRIM_LOCATIONS = [0, 0.45, 1] as const;

const TITANIUM_RAISED = (CARD_SURFACE_VARIANT as CardSurfaceVariant) === 'raised';

const TITANIUM_COLOR: ThemeColorTokens = {
  text: '#1A1A1A',
  textMuted: '#666666',
  textOnAccent: '#F8FAFC',
  canvas: TITANIUM_RAISED ? TITANIUM_EXPERIMENT.canvas : '#FFFFFF',
  canvasEnd: TITANIUM_RAISED ? TITANIUM_EXPERIMENT.canvasEnd : '#F7F7F7',
  canvasSoft: TITANIUM_RAISED ? TITANIUM_EXPERIMENT.canvasSoft : '#FFFFFF',
  canvasSoftEnd: TITANIUM_RAISED ? TITANIUM_EXPERIMENT.canvasSoftEnd : '#F5F5F5',
  surface: '#FFFFFF',
  surfaceRaised: '#FFFFFF',
  surfaceSubtle: '#F5F5F5',
  outlineCard: TITANIUM_RAISED ? TITANIUM_EXPERIMENT.card : 'transparent',
  border: OUTLINE_BORDER.titanium[OUTLINE_BORDER_VARIANT],
  borderStrong: '#1A1A1A',
  divider: 'rgba(0,0,0,0.06)',
  overlay: 'rgba(0,0,0,0.06)',
  overlayPressed: 'rgba(0,0,0,0.10)',
  primary: PRIMARY,
  primaryFill: PRIMARY,
  onPrimary: TITANIUM_RAISED ? TITANIUM_EXPERIMENT.onPrimary : ON_PRIMARY,
  primarySurface: TITANIUM_RAISED ? TITANIUM_EXPERIMENT.primarySurface : '#E8F5F4',
  onPrimarySurface: TITANIUM_RAISED ? TITANIUM_EXPERIMENT.onPrimarySurface : '#18504F',
  accent: TITANIUM_RAISED ? TITANIUM_EXPERIMENT.accent : PRIMARY,
  cta: '#0EA5E9',
  success: '#059669',
  successOn: '#FFFFFF',
  warning: '#B45309',
  danger: '#B91C1C',
  dangerOn: '#FFFFFF',
  tabBar: 'rgba(255, 255, 255, 0.85)',
  tabInactive: '#666666',
  icon: '#1A1A1A',
};

/**
 * Dark mode is neutral near-black, matching the redesigned Home. Every surface
 * here is white-alpha, so these few opaque values decide the whole theme's hue:
 * when they were navy every card layered over them read navy too.
 *
 * Information cards must use `outlineCard` via `outlineCardChrome`,
 * not `surface` — `surface` stays as a lightly raised chrome fill for docks/sheets only.
 */

const NEBULA_COLOR: ThemeColorTokens = {
  text: '#FFFFFF',
  textMuted: '#A0A0A6',
  textOnAccent: '#000000',
  canvas: '#000000',
  canvasEnd: '#111111',
  // Chrome sits a hair above the canvas and fades into it, so the top bar
  // reads as raised without leaving a visible band across the page.
  canvasSoft: '#000000',
  canvasSoftEnd: '#000000',
  surface: 'rgba(255,255,255,0.08)',
  surfaceRaised: 'rgba(255,255,255,0.12)',
  surfaceSubtle: 'rgba(255,255,255,0.04)',
  outlineCard: 'rgba(255,255,255,0.09)',
  border: 'rgba(255,255,255,0.15)',
  borderStrong: 'rgba(255,255,255,0.25)',
  divider: 'rgba(255,255,255,0.08)',
  overlay: 'rgba(255,255,255,0.1)',
  overlayPressed: 'rgba(255,255,255,0.16)',
  primary: '#D9C4EA',
  primaryFill: PRIMARY,
  onPrimary: ON_PRIMARY,
  primarySurface: 'rgba(255,255,255,0.15)',
  onPrimarySurface: '#FFFFFF',
  accent: '#FFFFFF',
  cta: '#FFFFFF',
  success: '#10B981',
  successOn: '#FFFFFF',
  warning: '#FBBF24',
  danger: '#FCA5A5',
  dangerOn: '#FFFFFF',
  tabBar: '#000000',
  tabInactive: '#A0A0A6',
  icon: '#FFFFFF',
};

export function getThemeTokens(mode: ThemeModeName): ThemeTokens {
  const color = mode === 'titanium' ? TITANIUM_COLOR : NEBULA_COLOR;
  return {
    mode,
    color,
    semantic: buildSemantic(color),
    immersive: IMMERSIVE_TOKENS,
    ...SHARED_TYPE,
  };
}

/**
 * Information / multi-data card chrome — `outlineCard` fill + quiet outline
 * border. Only opaque Titanium raised cards receive a shared shadow.
 * Use for creator suggestion, category, merchant/info, profile info cards.
 * Do not use on media-first cards.
 */
export function outlineCardChrome(tokens: ThemeTokens): {
  backgroundColor: string;
  borderColor: string;
  shadowColor?: string;
  shadowOffset?: { width: number; height: number };
  shadowOpacity?: number;
  shadowRadius?: number;
  elevation?: number;
} {
  return {
    backgroundColor: tokens.semantic.surface.outlineCard,
    borderColor:
      tokens.mode === 'titanium' && CARD_SURFACE_VARIANT === 'raised'
        ? TITANIUM_EXPERIMENT.cardBorder
        : tokens.semantic.border.subtle,
    ...informationCardShadow(tokens),
  };
}

/** Card-only shadow for outer wrappers when a card clips its contents. */
export function informationCardShadow(tokens: ThemeTokens) {
  // Native Android shadows can show through transparent card interiors.
  // The outline variant deliberately has no opaque fill and must stay flat.
  return tokens.mode === 'titanium' && CARD_SURFACE_VARIANT === 'raised'
    ? TITANIUM_EXPERIMENT.cardShadow : {};
}

/** Filled-button shadow in the raised variant; empty on Nebula and outline mode. */
export function titaniumRaisedShadow(tokens: ThemeTokens): {
  shadowColor?: string;
  shadowOffset?: { width: number; height: number };
  shadowOpacity?: number;
  shadowRadius?: number;
  elevation?: number;
} {
  if (CARD_SURFACE_VARIANT !== 'raised') return {};
  // 2. In dark mode, bump shadowOpacity slightly so the offset shadow is visible against dark surfaces
  if (tokens.mode === 'nebula') {
    return {
      shadowColor: 'transparent',
      shadowOpacity: 0,
      elevation: 0,
    };
  }
  return TITANIUM_EXPERIMENT.buttonShadow;
}

/** Scrim ramp for text/controls resting on media (LinearGradient bottom-up). */
export function mediaScrimGradient(): {
  colors: readonly [string, string, string];
  locations: readonly [number, number, number];
} {
  return { colors: MEDIA_SCRIM_COLORS, locations: MEDIA_SCRIM_LOCATIONS };
}

export function pageCanvasGradient(tokens: ThemeTokens): readonly [string, string] {
  return [tokens.color.canvas, tokens.color.canvasEnd];
}

export function softCanvasGradient(tokens: ThemeTokens): readonly [string, string] {
  return [tokens.color.canvasSoft, tokens.color.canvasSoftEnd];
}
/** Find capture actions: edit this palette to experiment without changing screens. */
export const FIND_ACTION_INK = { titanium: '#614578', nebula: '#D9C4EA' } as const;
export const FIND_SURFACE_SHADOW = {
  outer: {offsetX: 1.5, offsetY: 3, blurRadius: 17, color: `${DEEP_VIOLET}59`}, // 35% opacity
  activity: {offsetX: 1, offsetY: 2, blurRadius: 12, color: `${DEEP_VIOLET}24`}, // 14% opacity
} as const;

/** Shared borderless surface for Find activity, products and places. */
export function raisedCardChrome(tokens: ThemeTokens) {
  return {
    backgroundColor: tokens.color.surfaceRaised,
    borderRadius: tokens.radius.lg,
    boxShadow: [FIND_SURFACE_SHADOW.activity],
  };
}

const PEWTER = { titanium: '#EDE9F0', nebula: '#342F3B' } as const;
export const FIND_ACTION_TINT = { titanium: 'rgba(120,76,216,0.065)', nebula: 'rgba(171,133,255,0.10)' } as const;

// Shared branded buttons and wallet chrome use the same foreground and surface pairs.
export const PRIMARY_ACTION_COLORS = {
  titanium: {ink: PRIMARY, tint: '#EFE8FA', fill: PRIMARY, onFill: ON_PRIMARY},
  nebula: {ink: FIND_ACTION_INK.nebula, tint: '#342B44', fill: PRIMARY, onFill: ON_PRIMARY},
} as const;

export const SETTINGS_IDENTITY_LAYOUT = {leading: 56, trailing: 36} as const;
export const WALLET_SURFACE_GRADIENT = {
  titanium: [PRIMARY_ACTION_COLORS.titanium.tint, PEWTER.titanium],
  nebula: [PRIMARY_ACTION_COLORS.nebula.tint, PEWTER.nebula],
} as const;

export const FIND_TOKEN_COLORS = {
  titanium: { ...PRIMARY_ACTION_COLORS.titanium, credit: '#20684E', creditTint: '#E5F2EB' },
  nebula: { ...PRIMARY_ACTION_COLORS.nebula, credit: '#97D9BA', creditTint: '#253B33' },
} as const;

/** Orb depth relative to the capture accent; 0 keeps the accent, 1 is black.
 * Change FIND_ACTION_INK[mode] to recolor both sets of actions.
 * Tune these shade weights separately to keep the orb richer than the tiles. */
export const FIND_ORB_SHADE_MIX = {
  titanium: { highlight: 0, middle: 0.20, edge: 0.40 },
  nebula: { highlight: 0.35, middle: 0.55, edge: 0.70 },
} as const;

export function findOrbPalette(tokens: ThemeTokens) {
  const accent = FIND_ACTION_INK[tokens.mode];
  const shade = (weight: number) => '#' + [1, 3, 5].map(offset =>
    Math.round(Number.parseInt(accent.slice(offset, offset + 2), 16) * (1 - weight))
      .toString(16).padStart(2, '0')).join('');
  const mix = FIND_ORB_SHADE_MIX[tokens.mode];
  return { highlight: shade(mix.highlight), middle: shade(mix.middle), edge: shade(mix.edge) };
}

/** Filter controls have their own depth, separate from information cards. */
// Each stop spans only the rounded perimeter. The label sits on an opaque face.
export const FILTER_CHIP_DEPTH = {
  titanium: {
    raised: '#FCFCFB', pressed: '#E8E7E5',
    raisedRims: [
      ['#FFFFFF', '#EAE9E8', '#B8B7B6'],
      ['#FFFFFF', '#F3F2F1', '#CCCBC9'],
      ['#FCFCFB', '#F8F8F7', '#DEDDDC'],
      ['#FCFCFB', '#FAFAF9', '#EFEEED'],
    ],
    pressedRims: [
      ['#AEADAB', '#C8C7C5', '#F7F6F5'],
      ['#C3C2BF', '#D3D2CF', '#DAD9D7'],
      ['#D4D3D0', '#DDDCDA', '#DEDDDB'],
      ['#E0DFDD', '#E4E3E1', '#E3E2E0'],
    ],
    shadowOpacity: 0.18,
  },
  nebula: {
    raised: '#24212A', pressed: '#4C405B',
    raisedRims: [
      ['#59535F', '#39343F', '#100E13'],
      ['#46414C', '#312D36', '#161419'],
      ['#36323B', '#2C2831', '#1C1920'],
      ['#2A272F', '#26232C', '#211E25'],
    ],
    pressedRims: [
      ['#241D2D', '#82718F', '#A794B9'],
      ['#302638', '#655371', '#786682'],
      ['#3B3046', '#554660', '#60506D'],
      ['#45394F', '#4D405A', '#51455E'],
    ],
    shadowOpacity: 0.34,
  },
} as const;

export function stashFilterChipChrome(tokens: ThemeTokens, selected: boolean) {
  const depth = FILTER_CHIP_DEPTH[tokens.mode];
  return {
    backgroundColor: selected ? depth.pressed : depth.raised,
    borderWidth: 0,
    borderRadius: tokens.radius.pill,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: selected ? 0 : depth.shadowOpacity,
    shadowRadius: 1.25,
    elevation: selected ? 0 : 1,
  };
}

/** Editorial surfaces for the owner’s Public Stash management flow. */
export function publicStashManagementColors(tokens: ThemeTokens) {
  if (tokens.mode === 'nebula') return {
    canvas: tokens.color.canvas, card: '#302C35', ink: tokens.color.text,
    muted: tokens.color.textMuted, cream: '#282322', inset: '#443A4E',
    locked: '#211C29', sage: '#477A52', sageText: '#BDE2C3',
    sageTint: '#233A2A', neutralSwitch: '#646468', border: tokens.color.border,
    action: tokens.color.primary, onAction: tokens.color.onPrimary, thumb: '#FFFFFF',
  };
  return {
    canvas: '#FFFFFF', card: '#FFFFFF', ink: '#1D1D1B', muted: '#55545A',
    cream: '#FAF7F2', inset: '#F1E9DF', locked: '#F3F1F8', sage: '#477A52',
    sageText: '#315C3A', sageTint: '#E3F1E4', neutralSwitch: '#C7C6C9',
    border: '#E8E4E0', action: '#1D1D1B', onAction: '#FFFFFF', thumb: '#FFFFFF',
  };
}

// Creator identity surfaces from the onboarding prototype, with a dark-mode success surface.
export const CREATOR_PAGE_COLORS = {
  titanium: { pass: '#33204C', avatar: '#E8DCFA', avatarInk: '#43296C', name: '#FBF5FF', handle: '#E5D4F5', outline: '#9176B4',
    passRing: '#BEA1ED', ready: '#ECE3FA', readyInk: '#201B26', readyBody: '#554366',
    readyRing: '#A57AD3', mark: '#E5F3E9', check: '#245946' },
  nebula: { pass: '#33204C', avatar: '#E8DCFA', avatarInk: '#43296C', name: '#FBF5FF', handle: '#E5D4F5', outline: '#9176B4',
    passRing: '#BEA1ED', ready: '#342B44', readyInk: '#FBF5FF', readyBody: '#E5D4F5',
    readyRing: '#BEA1ED', mark: '#253B33', check: '#97D9BA' },
} as const;

const HEADER_GRADIENT = [DEEP_VIOLET, '#2B1D42', '#3C2B60'] as const;

/** Sphere-inspired Stash header and segmented controls. */
export const STASH_HEADER = {
  titanium: { glow: '#528EFF', orbit: '#AAC8FF', gradient: HEADER_GRADIENT, pewter: PEWTER.titanium, search: '#FCFAFF', searchInk: '#362C42', hint: '#685A73' },
  nebula: { glow: '#467FEE', orbit: '#A9BCFF', gradient: HEADER_GRADIENT, pewter: PEWTER.nebula, search: '#EDE9F2', searchInk: '#302639', hint: '#64576D' },
} as const;

/** Continuous Find chrome across the fixed title and scrolling banner in both modes. */
export const FIND_HEADER = {
  text: '#FAF6FF', accent: '#D4B9FF', muted: '#E5DBEF', glass: 'rgba(255,255,255,0.08)',
  outline: 'rgba(235,217,255,0.3)', unread: '#78DEBC',
  gradient: HEADER_GRADIENT,
  light: '#B899FF', markFill: 'rgba(255,255,255,0.10)', markEdge: 'rgba(255,255,255,0.16)',
} as const;

/** Public Stash glass cover. Both halves meet at the same lavender base. */
export const PUBLIC_STASH_GLASS = {
  titanium: {
    base: '#DFD8FA', lilac: '#AD93EE', sky: '#8CC8FF', blush: '#FFDAD6',
    pane: 'rgba(255,255,255,0.48)', edge: 'rgba(255,255,255,0.78)', ink: '#302041',
    route: PRIMARY, shadow: 'rgba(45,24,79,0.24)',
  },
  nebula: {
    base: '#30264B', lilac: '#8855CA', sky: '#4177BB', blush: '#A75591',
    pane: 'rgba(255,255,255,0.12)', edge: 'rgba(255,255,255,0.28)', ink: FIND_HEADER.text,
    route: FIND_HEADER.accent, shadow: 'rgba(12,7,33,0.4)',
  },
} as const;
