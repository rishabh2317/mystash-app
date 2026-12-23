import assert from 'node:assert/strict';
import { it } from 'node:test';
import { responsiveLayout, shopColumns, publicShopColumns, tileWidthFor } from './responsive';
import { SPACING } from './spacing';
import { exploreLayout } from '../ui/exploreLayout';
import { placesColumnCount } from '../ui/stashPlaces';
import { productPhotoHeight } from '../ui/productFacts';

for (const [width, height] of [[320,640],[360,800],[390,844],[412,915],[432,960]]) {
  for (const fontScale of [1, 1.3, 1.6, 2]) {
    it(`fits phone grids at ${width}×${height} with ${fontScale}x text`, () => {
      const layout = responsiveLayout({width, height, fontScale});
      const columns = shopColumns(width, fontScale);
      assert.equal(placesColumnCount(width, fontScale), columns);
      assert.equal(publicShopColumns(width, fontScale), columns);
      assert.ok(exploreLayout(width, fontScale).columns <= columns);
      if (fontScale === 1) assert.equal(columns, 2);
      if (fontScale >= 1.6) {
        assert.equal(columns, 1);
        assert.ok(layout.stack);
      }
      const available = width - 2 * SPACING.screenGutter;
      const tile = tileWidthFor(available, columns, SPACING.gridGap);
      const used = columns * tile + (columns - 1) * SPACING.gridGap;
      assert.ok(used <= available && used > available - columns);
      assert.ok(tile >= 138);
      assert.ok(productPhotoHeight(width, height, fontScale) <= productPhotoHeight(width, height));
    });
  }
}
it('responds to window changes and constrained height independently of width', () => {
  assert.equal(responsiveLayout({width: 432, height: 960}).wide, true);
  assert.equal(responsiveLayout({width: 432, height: 960, fontScale: 2}).compact, true);
  assert.equal(responsiveLayout({width: 800, height: 360}).short, true);
  assert.equal(shopColumns(300), 1);
  assert.equal(publicShopColumns(640, 1), 3);
  assert.equal(publicShopColumns(960, 1), 4);
  assert.equal(publicShopColumns(960, 2), 2);
});
