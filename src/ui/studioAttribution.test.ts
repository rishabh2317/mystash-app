import assert from 'node:assert/strict';
import { it } from 'node:test';
import { buildAddToCartLoginHref, parseAuthIntent } from '../navigation/authIntent';
import { hydrateCartLines } from '../services/cartLineMap';
import { mapFeedProductToCatalogViewModel } from '../mappers/feedProductMapper';
import { productPagePath } from './productPage';

const collection = 'fb25da70-e6a0-4ceb-8f6c-4201c12506cd';
const tag = '41d5566f-f80f-43e7-bb56-d6f5f84efc1d';
const row = '727d9504-55c1-4b87-890e-01165d347e51';
const catalog = 'e3c4f195-d9bc-4b42-a652-20988ad48955';

it('retains exactly one creator reference through sign-in from Watch or a collection', () => {
  for (const collectionTagId of [tag, undefined]) {
    const product = mapFeedProductToCatalogViewModel({
      id: row, catalog_product_id: catalog, name: 'Product', price: '10', image: '', creatorOffer: true, collectionTagId,
    } as Parameters<typeof mapFeedProductToCatalogViewModel>[0]);
    const href = buildAddToCartLoginHref(catalog, collection, product.collectionTagId, product.videoProductId);
    assert.ok(href);
    assert.deepEqual(parseAuthIntent(href.params), {
      intent: href.params.intent, catalogProductId: catalog, collectionId: collection,
      ...(collectionTagId ? { collectionProductTagId: tag } : { videoProductId: row }),
    });
  }
  assert.equal(buildAddToCartLoginHref(catalog, collection, tag, row), null);
  assert.equal(buildAddToCartLoginHref(catalog, undefined, tag), null);
});

it('keeps creator context for a Stash product page and isolates personal imports', () => {
  const [line] = hydrateCartLines([{ cartItemId: 'saved', catalogProductId: catalog,
    source: { collectionId: collection, collectionProductTagId: tag, creatorOffer: true },
  }]);
  const attrs = { ...line.source, collectionTagId: line.source?.collectionProductTagId };
  assert.equal(attrs.creatorOffer, true);
  assert.equal(productPagePath(catalog, attrs),
    '/product/' + catalog + '?collectionId=' + collection + '&creatorOffer=1&collectionTagId=' + tag);
  assert.equal(productPagePath(catalog, { ...attrs, userImportId: 'personal' }),
    '/product/' + catalog + '?userImportId=personal');
});
