/** Shared by theme styles and pure geometry (grid widths, scroll offsets and rail pitches). */
export const SPACING = {
  // Fine insets within dense controls, badges and metadata rows.
  hair: 2,
  badgeInset: 3,
  compactInset: 6,
  controlInset: 10,
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,

  panelInset: 20,
  emptyInset: 28,
  listEnd: 40,
  screenGutter: 16,
  mediaGutter: 14,
  sectionGap: 20,
  headingGap: 12,
  // A centered 22dp title in a 44–48dp action row already has 11–13dp below it.
  actionHeadingGap: 0,
  gridGap: 12,
  listGap: 12,
  railGap: 8,
  cardPadding: 12,
  roomyCardPadding: 16,
  imageLabelGap: 12,
  metadataGap: 4,
  iconLabelGap: 8,
  searchTabsGap: 12,
  sheetGutter: 16,
  sheetSectionGap: 16,
  dockGap: 8,
} as const;

export type ThemeSpacing = { readonly [K in keyof typeof SPACING]: number };
