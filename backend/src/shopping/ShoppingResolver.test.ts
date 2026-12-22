import assert from 'node:assert/strict';
import { describe, it, afterEach } from 'node:test';
import type { CatalogProduct } from '../product-intelligence/domain/types';
import { AffiliateService } from './AffiliateService';
import { ShoppingResolver } from './ShoppingResolver';
import {
  resetShoppingConfigurationCache,
  setShoppingConfigurationForTests,
} from './ShoppingConfiguration';
import { shoppingOfferId } from './storedDestinations';

afterEach(() => {
  resetShoppingConfigurationCache();
});

function product(overrides: Partial<CatalogProduct> = {}): CatalogProduct {
  return {
    id: 'product-1',
    canonicalSlug: 'product-1',
    brand: null,
    name: 'Product',
    normalizedName: 'product',
    model: null,
    category: null,
    description: null,
    imageUrl: null,
    merchant: 'Official Store',
    merchantUrl: 'https://merchant.example/products/1',
    preferredShoppingUrl: 'https://shop.example/products/1',
    affiliateUrl: 'https://mystash.go.link/?d=legacy',
    shoppingProvider: 'merchant',
    currency: null,
    price: null,
    status: 'ACTIVE',
    verificationStatus: 'VERIFIED',
    verificationProvider: 'serper',
    verificationSource: 'serper',
    verificationVersion: 'v1',
    lastVerifiedAt: null,
    aiConfidence: null,
    matchConfidence: null,
    verificationConfidence: null,
    mergedIntoId: null,
    metadata: {},
    ...overrides,
  };
}

describe('ShoppingResolver', () => {
  it('ignores legacy affiliate URLs while affiliate support is disabled', () => {
    const resolver = new ShoppingResolver(
      new AffiliateService({ enabled: false, provider: 'none' }),
    );

    const result = resolver.resolve(product());

    assert.equal(result?.url, 'https://shop.example/products/1');
    assert.equal(result?.destinationType, 'preferred');
    assert.equal(result?.affiliateProvider, null);
  });

  it('falls back from preferred shopping URL to the canonical merchant URL', () => {
    const resolver = new ShoppingResolver(
      new AffiliateService({ enabled: false, provider: 'none' }),
    );

    const result = resolver.resolve(product({ preferredShoppingUrl: 'javascript:alert(1)' }));

    assert.equal(result?.url, 'https://merchant.example/products/1');
    assert.equal(result?.destinationType, 'merchant');
  });

  it('returns no destination when every URL is missing or unsafe', () => {
    const resolver = new ShoppingResolver(
      new AffiliateService({ enabled: false, provider: 'none' }),
    );

    const result = resolver.resolve(
      product({ preferredShoppingUrl: null, merchantUrl: 'file:///tmp/product', affiliateUrl: null }),
    );

    assert.equal(result, null);
  });

  it('configured buying URL beats preferred and merchant discovery fields', () => {
    const resolver = new ShoppingResolver(
      new AffiliateService({ enabled: false, provider: 'none' }),
    );

    const result = resolver.resolve(
      product({
        preferredShoppingUrl: 'https://www.apple.com/iphone/',
        merchantUrl: 'https://merchant.example/products/1',
        metadata: {
          shoppingSelection: {
            configuredBuyingUrl: 'https://campaign.example/buy/iphone-16e',
          },
        },
      }),
    );

    assert.equal(result?.url, 'https://campaign.example/buy/iphone-16e');
    assert.equal(result?.destinationType, 'configured');
  });

  it('file productOverrides configuredBuyingUrl beats discovered preferred URL', () => {
    setShoppingConfigurationForTests({
      preferredMerchant: null,
      merchantPriority: ['amazon', 'official', 'merchant'],
      productOverrides: {
        'product-1': {
          configuredBuyingUrl: 'https://campaign.example/file-override',
        },
      },
    });
    const resolver = new ShoppingResolver(
      new AffiliateService({ enabled: false, provider: 'none' }),
    );
    const result = resolver.resolve(
      product({
        preferredShoppingUrl: 'https://www.amazon.in/dp/B0CHX3QBCH',
        metadata: {},
      }),
    );
    assert.equal(result?.url, 'https://campaign.example/file-override');
    assert.equal(result?.destinationType, 'configured');
  });

  it('resolves a stored shopping candidate by offerId without inventing a URL', () => {
    const resolver = new ShoppingResolver(
      new AffiliateService({ enabled: false, provider: 'none' }),
    );
    const catalog = product({
      preferredShoppingUrl: 'https://www.amazon.in/dp/PRIMARY',
      merchantUrl: 'https://merchant.example/products/1',
      metadata: {
        shopping_candidates: [
          { url: 'https://www.amazon.in/dp/PRIMARY', shoppingProvider: 'amazon' },
          { url: 'https://www.flipkart.com/p/itm', shoppingProvider: 'flipkart' },
        ],
      },
    });
    const flipkart = shoppingOfferId('https://www.flipkart.com/p/itm');
    const selected = resolver.resolve(catalog, { offerId: flipkart });
    assert.equal(selected?.url, 'https://www.flipkart.com/p/itm');
    assert.equal(resolver.resolve(catalog)?.url, 'https://www.amazon.in/dp/PRIMARY');
    assert.equal(resolver.resolve(catalog, { offerId: 'unknown-offer' }), null);
  });
});

it('expired stock and explicit market exclusions reject a cached selection without substituting another URL', () => {
  const resolver = new ShoppingResolver(new AffiliateService({ enabled: false, provider: 'none' }));
  const url = 'https://example.org/products/test';
  const offerId = shoppingOfferId(url);
  const row = (availability: string) => product({ metadata: { shopping_candidates: [
    { url, availability, countryAvailability: { excludedCountries: ['IN'] } },
  ] } });
  assert.equal(resolver.resolve(row('InStock'), { offerId, country: 'US' })?.url, url);
  assert.equal(resolver.resolve(row('InStock'), { offerId, country: 'IN' }), null);
  assert.equal(resolver.resolve(row('OutOfStock'), { offerId, country: 'US' }), null);
});
