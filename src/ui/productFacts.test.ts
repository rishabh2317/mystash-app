import assert from 'node:assert/strict';
import { test } from 'node:test';
import { productFacts, productPhotoHeight, type ProductSummary } from './productFacts';
import { findListingOffer, productPageOfferCta } from './productPage';

const sample: ProductSummary = {
  productId: 'test',
  title: 'Canvas bag · blue',
  brand: 'Studio',
  heroImage: null,
  galleryImages: [],
  description: null,
  category: null,
  specifications: {},
};
test('highlights at most three unique attributes missing from the title and keeps full specifications', () => {
  const { facts, chips } = productFacts(
    {
      ...sample,
      specifications: {
        color: 'Blue',
        size: 'Small',
        material: 'Canvas',
        capacity: '2 L',
        finish: 'Matte',
        weight: '120 g',
        source_url: 'bad',
        brand: 'Studio',
        other: 'N/A',
      },
    },
    [{ attribute: 'size', value: 'small' }],
  );
  assert.deepEqual(chips, ['Small', '2 L', '120 g']);
  assert.equal(facts.length, 6);
  assert.equal(facts.find((f) => f.attribute === 'Finish')?.value, 'Matte');
});
test('keeps category visible for sparse results and hides empty rows', () => {
  assert.deepEqual(productFacts(sample), { facts: [], chips: [] });
  assert.deepEqual(productFacts({ ...sample, category: 'Travel bags' }).chips, ['Travel bags']);
  assert.deepEqual(productFacts(sample, [{ attribute: 'case_material', value: 'Cotton' }]).facts, [
    { attribute: 'Case material', value: 'Cotton' },
  ]);
});
test('sizes photo and loading state together on compact and large devices', () => {
  assert.equal(productPhotoHeight(768, 1024), 356);
  assert.equal(productPhotoHeight(360, 800), 292);
  assert.equal(productPhotoHeight(432, 960), 350);
  assert.equal(productPhotoHeight(800, 360), 146);
});
test('uses the merchant action and variant status independently of the product match', () => {
  const offer = {
    id: 'one',
    merchant: 'Example',
    price: null,
    currency: null,
    availability: null,
    action: 'buy' as const,
  };
  assert.equal(productPageOfferCta(offer), 'View');
  assert.equal(productPageOfferCta({...offer,verifiedExact:true,availability:'Out of stock'}), 'View');
  assert.equal(productPageOfferCta(findListingOffer({verifiedExact:true,variant:{status:'alternative',label:'Another size'}},true)), 'View');
  assert.equal(productPageOfferCta(findListingOffer({verifiedExact:false,label:'Buy'},true)), 'View');
  for (const action of ['buy', 'listing'] as const) {
    assert.equal(productPageOfferCta({ action, verifiedExact: true }), 'Buy now');
    assert.equal(
      productPageOfferCta({
        action,
        verifiedExact: true,
        variant: { status: 'matching', label: '500 ml' },
      }),
      'Buy now',
    );
    for (const status of ['alternative', 'unconfirmed'] as const)
      assert.equal(
        productPageOfferCta({
          action,
          verifiedExact: true,
          variant: { status, label: 'Size' },
        }),
        'View',
      );
  }
  assert.equal(productPageOfferCta(findListingOffer({ verifiedExact: true }, true)), 'Buy now');
  assert.equal(productPageOfferCta(findListingOffer({ label: 'Buy' }, false)), 'View');
  assert.equal(productPageOfferCta(findListingOffer({ label: 'Buy' }, true)), 'Buy now');
  assert.equal(productPageOfferCta(findListingOffer({ label: 'View listing' }, true)), 'View');
  assert.equal(productPageOfferCta({ action: 'none', verifiedExact: true }), null);
  assert.equal(productPageOfferCta({ ...offer, action: 'listing' }), 'View');
  for (const status of ['alternative', 'unconfirmed'] as const) {
    assert.equal(
      productPageOfferCta({
        ...offer,
        variant: { status, label: 'Check size' },
      }),
      'View',
    );
    assert.equal(
      productPageOfferCta({
        ...offer,
        action: 'none',
        variant: { status, label: 'Unavailable' },
      }),
      null,
    );
  }
});
