import { gridCardLayout } from '../ui/productCardLayout';
import { typeStyle, screenTitleStyle } from './typography';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  CARD_SURFACE_VARIANT,
  FIND_ACTION_INK,
  FIND_HEADER,
  PRIMARY_ACTION_COLORS,
  FILTER_CHIP_DEPTH,
  OUTLINE_BORDER_VARIANT,
  TITANIUM_EXPERIMENT,
  getThemeTokens,
  informationCardShadow,
  surfaceShadow,
  raisedCardChrome,
  insetRadius,
  mediaScrimGradient,
  outlineCardChrome,
  pageCanvasGradient,
  softCanvasGradient,
} from './tokens';

/** RGB channels of a `#rrggbb` token value. */
function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

describe('theme tokens', () => {
  it('keeps responsive titles, compact labels and reading sizes consistent across themes', () => {
    for (const mode of ['titanium', 'nebula'] as const) {
      const t = getThemeTokens(mode);
      for (const [width, size] of [[320,24],[360,24],[390,26],[432,28],[800,28]]) {
        const title = screenTitleStyle(t, width);
        assert.equal(title.fontSize, size);
        assert.equal(title.lineHeight, size + 6);
      }
      for (const [role, size, height, face] of [
        ['sectionTitle',16,22,'semibold'], ['identityTitle',16,22,'semibold'],
        ['gridCardTitle',13,18,'medium'], ['cardTitleLarge',14,20,'medium'],
        ['body',15,22,'regular'], ['bodyMuted',14,20,'regular'],
        ['buttonLabel',15,20,'semibold'], ['cta',13,18,'semibold'],
        ['offerMeta',12,16,'regular'], ['tileMeta',12,16,'regular'],
      ] as const) {
        const style = typeStyle(t, role);
        assert.deepEqual([style.fontSize, style.lineHeight, style.fontFamily], [size,height,t.fontFamily[face]], role);
      }
    }
  });

  it('keeps action and status text legible and Find filters distinct', () => {
    const luminance = (hex: string) => channels(hex).map(value => {
      const v = value / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const contrast = (a: string, b: string) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
    for (const mode of ['titanium', 'nebula'] as const) {
      const c = getThemeTokens(mode).color;
      for (const [ink, fill] of [[c.onPrimary, c.primaryFill], [c.successText, c.surface],
        [c.successOn, c.successFill], [c.dangerOn, c.dangerFill], [c.danger, c.surface]]) {
        assert.ok(contrast(ink, fill) >= 4.5, mode + ' insufficient contrast ' + ink + ' on ' + fill);
      }
      const colors = FILTER_CHIP_DEPTH[mode];
      assert.ok(contrast(FIND_ACTION_INK[mode], colors.raised) >= 3);
      assert.ok(contrast(getThemeTokens(mode).color.text, colors.pressed) >= 4.5);
    }
    assert.ok(contrast(FILTER_CHIP_DEPTH.nebula.pressed, FILTER_CHIP_DEPTH.nebula.raised) >= 1.5);
  });

  it('exposes the same semantic keys for Titanium and Nebula', () => {
    const t = getThemeTokens('titanium');
    const n = getThemeTokens('nebula');
    assert.deepEqual(Object.keys(t.color).sort(), Object.keys(n.color).sort());
    assert.deepEqual(Object.keys(t.semantic).sort(), Object.keys(n.semantic).sort());
    assert.equal(t.space.md, 16);
    assert.equal(n.radius.md, 12);
    assert.equal(t.motion.themeMs, 300);
    assert.equal(t.motion.thumbnailFadeMs, 300);
    assert.equal(t.motion.thumbnailFadeReducedMs, 80);
  });

  it('keeps modes visually distinct while sharing type/space', () => {
    const t = getThemeTokens('titanium');
    const n = getThemeTokens('nebula');
    assert.notEqual(t.color.text, n.color.text);
    assert.notEqual(t.color.canvas, n.color.canvas);
    assert.equal(t.color.primaryFill, n.color.primaryFill);
    assert.equal(t.fontSize.body, n.fontSize.body);
    if (CARD_SURFACE_VARIANT === 'raised') {
      assert.equal(t.color.accent, TITANIUM_EXPERIMENT.accent);
    } else {
      assert.equal(t.color.accent, '#000000');
    }
    assert.equal(n.color.accent, '#FFFFFF');
  });

  it('provides page and soft gradients for existing surface washes', () => {
    const t = getThemeTokens('titanium');
    if (CARD_SURFACE_VARIANT === 'raised') {
      assert.deepEqual(pageCanvasGradient(t), [
        TITANIUM_EXPERIMENT.canvas,
        TITANIUM_EXPERIMENT.canvasEnd,
      ]);
      assert.deepEqual(softCanvasGradient(t), [
        TITANIUM_EXPERIMENT.canvasSoft,
        TITANIUM_EXPERIMENT.canvasSoftEnd,
      ]);
    } else {
      assert.deepEqual(pageCanvasGradient(t), ['#FFFFFF', '#F7F7F7']);
      assert.deepEqual(softCanvasGradient(t), ['#FFFFFF', '#F5F5F5']);
    }
  });

  it('uses the brand fill for primary actions in both themes with readable ink', () => {
    for (const mode of ['titanium', 'nebula'] as const) {
      const color = getThemeTokens(mode).color;
      assert.equal(color.primaryFill, '#492B78');
      assert.equal(PRIMARY_ACTION_COLORS[mode].fill, color.primaryFill);
      assert.equal(PRIMARY_ACTION_COLORS[mode].onFill, color.onPrimary);
      assert.equal(color.onPrimary, '#FFFFFF');
    }
    assert.equal(getThemeTokens('titanium').color.primary, '#492B78');
    assert.notEqual(getThemeTokens('nebula').color.primary, '#492B78');
  });

  it('keeps immersive on-media tokens mode-invariant', () => {
    const t = getThemeTokens('titanium');
    const n = getThemeTokens('nebula');
    assert.deepEqual(t.immersive, n.immersive);
    /** Content on media is always light; it must not flip with the theme. */
    assert.equal(t.immersive.text, '#FFFFFF');
    assert.equal(t.immersive.icon, '#FFFFFF');
    assert.notEqual(t.immersive.surface, t.color.surface);
  });

  it('uses near-black violet across Nebula pages and navigation while keeping video black', () => {
    const n = getThemeTokens('nebula');
    const base = '#100C18';
    assert.equal(FIND_HEADER.gradient[0], '#1D152B');
    assert.deepEqual(pageCanvasGradient(n), [base, base]);
    assert.deepEqual(softCanvasGradient(n), [base, base]);
    assert.equal(n.color.tabBar, base);
    assert.equal(n.immersive.stage, '#000000');
    assert.equal(n.color.text, '#FFFFFF');
    assert.equal(n.color.icon, '#FFFFFF');
  });

  it('keeps information-card chrome and Titanium-only shadow centralized', () => {
    assert.ok(['outline', 'raised'].includes(CARD_SURFACE_VARIANT));
    for (const mode of ['titanium', 'nebula'] as const) {
      const tokens = getThemeTokens(mode);
      if (CARD_SURFACE_VARIANT === 'raised') {
        assert.notEqual(tokens.color.outlineCard, 'transparent');
        assert.notEqual(tokens.semantic.surface.outlineCard, 'transparent');
      } else {
        assert.equal(tokens.color.outlineCard, mode === 'titanium' ? 'transparent' : 'rgba(255, 255, 255, 0.07)');
        assert.equal(tokens.semantic.surface.outlineCard, tokens.color.outlineCard);
      }
      if(mode==='nebula'||CARD_SURFACE_VARIANT==='outline')assert.notEqual(tokens.semantic.surface.outlineCard, tokens.semantic.surface.canvas);
      else assert.equal(tokens.semantic.surface.outlineCard,TITANIUM_EXPERIMENT.card);
      assert.equal(tokens.semantic.border.subtle, tokens.color.border);
      assert.equal(tokens.semantic.text.primary, tokens.color.text);
      assert.equal(tokens.semantic.text.secondary, tokens.color.textMuted);
      assert.equal(tokens.semantic.accent, tokens.color.primary);
      const chrome = outlineCardChrome(tokens);
      assert.equal(chrome.backgroundColor, tokens.semantic.surface.outlineCard);
      assert.equal(
        chrome.borderColor,
        tokens.mode === 'titanium' && CARD_SURFACE_VARIANT === 'raised'
          ? TITANIUM_EXPERIMENT.cardBorder
          : tokens.semantic.border.subtle,
      );
    }
    const t = getThemeTokens('titanium');
    const n = getThemeTokens('nebula');
    if (CARD_SURFACE_VARIANT === 'raised') {
      assert.equal(t.color.outlineCard, TITANIUM_EXPERIMENT.card);
      assert.equal(t.color.canvas, TITANIUM_EXPERIMENT.canvas);
      assert.equal(t.color.canvasEnd, TITANIUM_EXPERIMENT.canvasEnd);
      assert.equal(t.color.canvasSoft, TITANIUM_EXPERIMENT.canvasSoft);
      assert.equal(t.color.primary, TITANIUM_EXPERIMENT.primary);
      const chrome = outlineCardChrome(t);
      assert.equal(chrome.backgroundColor, TITANIUM_EXPERIMENT.card);
      assert.equal(chrome.borderColor, TITANIUM_EXPERIMENT.cardBorder);
      assert.equal(n.color.outlineCard, 'rgba(255,255,255,0.09)');
      assert.equal(n.color.canvas, '#100C18');
    }
    const chrome = outlineCardChrome(t);
    if (CARD_SURFACE_VARIANT === 'raised') {
      assert.deepEqual(chrome.boxShadow, [{offsetX:0, offsetY:2, blurRadius:8, color:'#1D152B14'}]);
    } else {
      assert.deepEqual(informationCardShadow(t), {});
      assert.equal(chrome.boxShadow, undefined);
    }
    assert.equal(outlineCardChrome(t, 'flat').boxShadow, undefined);
    assert.equal(outlineCardChrome(n).boxShadow, undefined);
  });

  it('reserves stronger shadows for grouped and floating surfaces and uses dark surface brightness', () => {
    const light = getThemeTokens('titanium');
    const dark = getThemeTokens('nebula');
    assert.deepEqual(raisedCardChrome(light).boxShadow, informationCardShadow(light).boxShadow);
    assert.deepEqual(raisedCardChrome(light, 'grouped').boxShadow,
      [{offsetX:0, offsetY:3, blurRadius:12, color:'#1D152B1C'}]);
    assert.deepEqual(surfaceShadow(light, 'floating').boxShadow,
      [{offsetX:0, offsetY:4, blurRadius:16, color:'#1D152B2E'}]);
    for (const level of ['card', 'grouped', 'floating'] as const) {
      assert.deepEqual(surfaceShadow(dark, level), {});
    }
    assert.notEqual(raisedCardChrome(dark).backgroundColor, raisedCardChrome(dark, 'grouped').backgroundColor);
  });

  it('keeps full-bleed media flush with its parent and nested radii nonnegative', () => {
    for (const mode of ['titanium','nebula'] as const) {
      const tokens = getThemeTokens(mode);
      const {radius} = tokens;
      assert.deepEqual([radius.badge, radius.thumbnail, radius.input, radius.filter,
        radius.card, radius.button, radius.feature, radius.header, radius.sheet], [6,8,12,12,16,16,20,22,24]);
      const media = gridCardLayout(tokens).media;
      assert.equal(media.borderTopLeftRadius, raisedCardChrome(tokens).borderRadius);
      assert.equal(media.borderTopRightRadius, raisedCardChrome(tokens).borderRadius);
      assert.equal(insetRadius(radius.feature, tokens.space.cardPadding), 8);
      assert.equal(insetRadius(radius.card, 20), 0);
    }
  });

  it('Titanium outline branch restores original canvas and transparent cards', () => {
    const src = readFileSync(join(process.cwd(), 'src/theme/tokens.ts'), 'utf8');
    assert.match(src, /canvas: TITANIUM_RAISED \? TITANIUM_EXPERIMENT\.canvas : '#FFFFFF'/);
    assert.match(src, /canvasEnd: TITANIUM_RAISED \? TITANIUM_EXPERIMENT\.canvasEnd : '#F7F7F7'/);
    assert.match(src, /canvasSoft: TITANIUM_RAISED \? TITANIUM_EXPERIMENT\.canvasSoft : '#FFFFFF'/);
    assert.match(src, /outlineCard: TITANIUM_RAISED \? TITANIUM_EXPERIMENT\.card : 'transparent'/);
  });

  it('keeps the selected outline border experiment unchanged', () => {
    assert.equal(OUTLINE_BORDER_VARIANT, 'crisp');
    const t = getThemeTokens('titanium');
    const n = getThemeTokens('nebula');
    assert.equal(t.color.border, 'rgba(0,0,0,0.14)');
    assert.equal(n.color.border, 'rgba(255,255,255,0.15)');
    assert.equal(t.elevation.card, 0);
    assert.equal(outlineCardChrome(t).borderColor,CARD_SURFACE_VARIANT==='raised'?TITANIUM_EXPERIMENT.cardBorder:t.color.border);
    assert.equal(outlineCardChrome(n).borderColor, n.color.border);
  });

  it('keeps immersive / media-first tokens distinct from outline card chrome', () => {
    const t = getThemeTokens('titanium');
    assert.notEqual(t.immersive.stage, 'transparent');
    assert.notEqual(t.immersive.surface, outlineCardChrome(t).backgroundColor);
    assert.equal(t.immersive.text, '#FFFFFF');
  });

  it('exposes the scales the immersive feed depends on', () => {
    const t = getThemeTokens('titanium');
    assert.equal(t.fontSize.micro, 11);
    assert.equal(t.fontSize.label, 13);
    assert.ok(t.fontSize.caption < t.fontSize.bodyStrong);
    assert.ok(t.fontSize.section < t.fontSize.display);
    assert.equal(t.radius.xxl, 22);
    assert.equal(t.stroke.strong, 2);
    const scrim = mediaScrimGradient();
    assert.equal(scrim.colors.length, scrim.locations.length);
    assert.equal(scrim.colors[0], 'transparent');
  });
});
