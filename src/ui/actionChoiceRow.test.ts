import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { getThemeTokens, outlineCardChrome } from '../theme/tokens';

const ROOT = process.cwd();

describe('ActionChoiceRow', () => {
  it('is an outlined action surface using shared chrome, not a filled card', () => {
    const src = readFileSync(join(ROOT, 'components/ui/ActionChoiceRow.tsx'), 'utf8');
    assert.match(src, /outlineCardChrome\(tokens, 'flat'\)/);
    assert.match(src, /borderWidth: StyleSheet\.hairlineWidth/);
    assert.match(src, /borderRadius: tokens\.radius\.md/);
    assert.match(src, /chevron-forward-outline/);
    assert.match(src, /typeStyle\(tokens, 'tileTitle'\)/);
    assert.match(src, /controlOpacity/);
    assert.doesNotMatch(src, /(?:boxShadow|shadowOpacity|elevation):/);
    for (const mode of ['titanium', 'nebula'] as const) {
      const chrome = outlineCardChrome(getThemeTokens(mode), 'flat');
      assert.equal(chrome.boxShadow, undefined);
      assert.ok(!('elevation' in chrome));
    }
  });
});
