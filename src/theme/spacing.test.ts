import assert from 'node:assert/strict';
import { it } from 'node:test';

import { gridCardLayout } from '../ui/productCardLayout';
import { minimumTouchTarget } from '../ui/feedA11y';
import { SPACING } from './spacing';
import { getThemeTokens } from './tokens';
import { typeStyle } from './typography';

it('shares layout values across modes, pure grid geometry and rendered card content', () => {
  for (const mode of ['titanium', 'nebula'] as const) {
    const tokens = getThemeTokens(mode);
    assert.deepEqual(tokens.space, SPACING);
    assert.deepEqual(gridCardLayout(tokens).body, {paddingHorizontal:12, paddingTop:12, gap:4});
    assert.equal(tokens.space.screenGutter, 16);
    assert.equal(tokens.space.gridGap, 12);
    assert.equal(tokens.space.listGap, 12);
    assert.equal(tokens.space.sectionGap, 20);
    assert.equal(tokens.space.sheetGutter, 16);
    assert.equal(tokens.space.sheetSectionGap, 16);
  }
});

it('accounts for the action touch area when spacing headings', () => {
  const t = getThemeTokens('titanium');
  const line = typeStyle(t, 'sectionTitle').lineHeight!;
  for (const os of ['android', 'ios']) {
    const gap = (minimumTouchTarget(os) - line) / 2 + t.space.actionHeadingGap;
    assert.ok(Math.abs(gap - t.space.headingGap) <= 1);
  }
});
