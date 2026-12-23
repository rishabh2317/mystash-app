import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getThemeTokens } from '../theme/tokens';
import { CATALOG_IMAGE_PLACEHOLDER } from '../types/catalogProduct';
import { merchantBadgeLayout } from './merchantBadgeLayout';
import { gridCardLayout } from './productCardLayout';
import { photoSources } from './productPhoto';

test('a stock placeholder never takes the place of a product or gallery photo', () => {
  const real = 'https://cdn.example.com/bag.jpg';
  assert.deepEqual(photoSources(CATALOG_IMAGE_PLACEHOLDER), []);
  assert.deepEqual(photoSources(CATALOG_IMAGE_PLACEHOLDER, [CATALOG_IMAGE_PLACEHOLDER, real]), [real]);
});

test('merchant marks stay inside the clear area at all badge sizes', () => {
  for (const size of [17, 18, 21, 22, 24, 34, 36]) {
    const { artworkSize, overlap, initialSize } = merchantBadgeLayout(size);
    assert.ok(overlap > 0 && artworkSize + 2 * overlap <= size);
    assert.ok(initialSize < artworkSize && initialSize >= 9);
  }
});

test('compact and standard card skeletons follow the same grid geometry in both themes', () => {
  for (const mode of ['titanium', 'nebula'] as const) {
    const tokens = getThemeTokens(mode);
    const rail = gridCardLayout(tokens, true);
    const grid = gridCardLayout(tokens);
    assert.deepEqual(rail.media, grid.media);
    assert.equal(rail.body.paddingTop, tokens.space.xs);
    assert.equal(rail.body.gap, 0);
    assert.equal(grid.body.paddingTop, tokens.space.imageLabelGap);
  }
  const skeleton = readFileSync('components/commerce/GridCardSkeleton.tsx', 'utf8');
  assert.match(skeleton, /gridCardLayout\(tokens, compactRail\)/);
  assert.match(skeleton, /BUTTON.footer/);
  assert.doesNotMatch(readFileSync('components/commerce/StashHomeSkeleton.tsx', 'utf8'), /StashCategoryCardSkeleton/);
});

test('public collections pair the title and count with the scrim and independent save action', () => {
  const tile = readFileSync('components/collection/CollectionTile.tsx', 'utf8').split("if (variant === 'public')")[1].split("if (variant === 'personal')")[0];
  assert.match(tile, /mediaScrimGradient\(\)/);
  assert.match(tile, /personalCollectionTitle\(collection\)/);
  assert.match(tile, /\{productLabel\}/);
  assert.match(tile, /stopPropagation.*\n\s*onSavePress\(\)/);
});
