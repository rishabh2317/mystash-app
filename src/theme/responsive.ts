/** Dimensions are layout dp, never device pixels. Pass measured container width for inset surfaces. */
type Viewport = { width: number; height?: number; fontScale?: number };

export function responsiveLayout({width, height = Infinity, fontScale = 1}: Viewport) {
  // Smaller system text shouldn't make the app pack more controls onto a narrow screen.
  const scale = Number.isFinite(fontScale) ? Math.max(1, fontScale) : 1;
  const textWidth = width / scale;
  return {
    scale,
    textWidth,
    compact: textWidth < 360,
    wide: textWidth >= 410,
    stack: textWidth < 280,
    short: height / scale < 480,
    largeText: scale >= 1.6,
  };
}

/** The same breakpoints drive cards and skeletons. At 320dp two 138dp tiles still fit. */
export function shopColumns(width: number, fontScale = 1): 1 | 2 {
  const {largeText, textWidth} = responsiveLayout({width, fontScale});
  return width < 320 || textWidth < 240 || largeText ? 1 : 2;
}

export function publicShopColumns(width: number, fontScale: number) {
  const {textWidth} = responsiveLayout({width, fontScale});
  if (width > 600) return textWidth > 900 ? 4 : textWidth > 600 ? 3 : textWidth >= 340 ? 2 : 1;
  return shopColumns(width, fontScale);
}

export function tileWidthFor(available: number, columns: number, gap: number) {
  return Math.max(0, Math.floor((available - (columns - 1) * gap) / columns));
}
