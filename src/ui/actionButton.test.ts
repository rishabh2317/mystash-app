import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { actionStyle, BUTTON, discoveryFollowColors, ICON } from '../theme/controls';
import { getThemeTokens, PRIMARY_ACTION_COLORS } from '../theme/tokens';
import { minimumTouchTarget, hitSlopToMinTarget } from './feedA11y';
import { APP_TAB_ITEMS, APP_TAB_ICON_SIZE } from './chrome';

describe('Shared action hierarchy', () => {
  for (const mode of ['titanium', 'nebula'] as const) {
    const t = getThemeTokens(mode);
    const palette = PRIMARY_ACTION_COLORS[mode];
    it(mode + ' uses solid primary and destructive actions and tinted secondary actions', () => {
      for (const variant of ['primary', 'filled', 'secondary', 'quiet', 'outlinePrimary', 'destructive'] as const) {
        const {ink, style, solid} = actionStyle(t, variant, false, 48);
        const destructive = variant === 'destructive';
        const filled = variant === 'primary' || variant === 'filled';
        assert.equal(solid, filled || destructive);
        assert.equal(ink, destructive ? t.color.dangerOn : filled ? palette.onFill : palette.ink);
        assert.equal(style.backgroundColor, destructive ? t.color.dangerFill : filled ? palette.fill :
          variant === 'secondary' ? palette.tint : 'transparent');
        assert.equal(style.borderWidth, variant === 'outlinePrimary' ? 1 : 0);
        assert.equal(style.borderColor, variant === 'outlinePrimary' ? palette.ink : 'transparent');
        assert.equal(style.width, variant === 'filled' || variant === 'outlinePrimary' ? '100%' : undefined);
        assert.equal(style.borderRadius, solid ? t.radius.button : t.radius.compact);
        assert.equal(style.minHeight, 48);
      }
    });
    it(mode + ' keeps discovery actions subtle and confirmed follows neutral', () => {
      assert.deepEqual(discoveryFollowColors(t, false), { background: palette.tint, ink: palette.ink });
      assert.deepEqual(discoveryFollowColors(t, true), {
        background: mode === 'nebula' ? t.color.overlay : t.color.surfaceSubtle,
        ink: t.color.textMuted,
      });
    });
    it(mode + ' respects larger requests and compact touch targets', () => {
      for (const os of ['android','ios']) {
        const min = minimumTouchTarget(os);
        assert.equal(actionStyle(t,'primary',false,min,52).style.minHeight,52);
        assert.equal(actionStyle(t,'quiet',false,min,40).style.minHeight,min);
        const compact = actionStyle(t,'outlinePrimary',true,min,undefined,'md').style;
        assert.equal(compact.minHeight,32);
        assert.equal(compact.width,'100%');
        assert.equal(compact.borderRadius,12);
        assert.equal(actionStyle(t,'primary',true,min).style.borderRadius,t.radius.pill);
        assert.equal(compact.minHeight + 2 * hitSlopToMinTarget(compact.minHeight,min), min);
      }
    });
  }
  it('keeps the action component wired to the shared style, interaction and accessibility states', () => {
    const src = readFileSync('components/ui/ActionButton.tsx', 'utf8');
    assert.match(src, /variant = 'primary'/);
    assert.match(src, /size = 'default'/);
    assert.match(src, /actionStyle\(tokens, variant, isCompact/);
    assert.match(src, /\.\.\.appearance.style/);
    assert.match(src, /disabled=\{disabled \|\| pending\}/);
    assert.match(src, /busy: pending/);
    assert.match(src, /opacity: controlOpacity\(phase, tokens.motion.pressOpacity\)/);
    assert.match(src, /appearance.solid \? informationCardShadow\(tokens\)/);
    assert.match(src, /typeStyle\(tokens, isCompact \? 'cta' : 'buttonLabel'\)/);
  });
  it('pairs active navigation glyphs and preserves the Watch reaction hierarchy', () => {
    assert.equal(APP_TAB_ICON_SIZE,24);
    for (const item of APP_TAB_ITEMS) assert.equal(item.icon, item.activeIcon + '-outline');
    assert.deepEqual([ICON.metadata, ICON.chevron, ICON.inline, ICON.card, ICON.toolbar, ICON.reaction, ICON.heart],
      [14,16,18,20,22,24,26]);
    assert.deepEqual([BUTTON.filter, BUTTON.footer, BUTTON.dockCompact, BUTTON.dock],[36,48,56,64]);
  });
});

describe('Press feedback', () => {
  it('keeps the reaction counts outside the animated glyph and respects reduced motion', () => {
    const glyph = readFileSync('components/engagement/ReelReaction.tsx', 'utf8');
    assert.match(glyph, /<PressFeedback[^>]*>[\s\S]*?<Ionicons[^>]*\/>\s*<\/PressFeedback>\s*<Text/);
    const motion = readFileSync('components/ui/PressFeedback.tsx', 'utf8');
    assert.match(motion, /pressed && !reducedMotion/);
    assert.match(motion, /ReduceMotion.System/);
    assert.match(motion, /pointerEvents="none"/);
  });
  it('keeps touch feedback independent of follow, like and save requests', () => {
    for (const name of ['Follow', 'Like', 'Save']) {
      const control = readFileSync('components/engagement/' + name + 'Control.tsx', 'utf8');
      assert.match(control, /<PressFeedback pressed=\{pressed\}/);
      assert.match(control, /onPress=\{onPress\}/);
      assert.match(control, /busy: pending, selected:/);
    }
  });
});
