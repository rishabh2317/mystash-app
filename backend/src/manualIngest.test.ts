import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapDraftRowToManualApiProduct, studioVideoMetadata, videoPoster } from './manualIngest';

describe('mapDraftRowToManualApiProduct', () => {
  it('returns catalogProductId, resolutionStatus, and merchantUrl after successful resolution', () => {
    const product = mapDraftRowToManualApiProduct({
      external_id: 'ext-1',
      name: 'Ray-Ban Meta',
      price: '₹39,900.00',
      currency: 'INR',
      image: 'https://img.example/p.jpg',
      affiliate_url: '',
      provider: 'manual',
      confidence: 1,
      merchant_url: 'https://amzn.in/d/08CvHpKL',
      brand: 'Ray-Ban',
      catalog_product_id: '409f5f02-9a17-423d-8249-c9c54e51a26f',
      resolution_status: 'VERIFIED',
    });
    assert.equal(product.catalogProductId, '409f5f02-9a17-423d-8249-c9c54e51a26f');
    assert.equal(product.resolutionStatus, 'VERIFIED');
    assert.equal(product.merchantUrl, 'https://amzn.in/d/08CvHpKL');
    assert.equal(product.brand, 'Ray-Ban');
    assert.equal(product.name, 'Ray-Ban Meta');
    assert.equal(product.price, '₹39,900.00');
  });

  it('omits invalid resolution/catalog fields instead of inventing UNRESOLVED', () => {
    const product = mapDraftRowToManualApiProduct({
      external_id: 'ext-2',
      name: 'Pending',
      price: '—',
      provider: 'manual',
      confidence: 1,
    });
    assert.equal(product.catalogProductId, undefined);
    assert.equal(product.resolutionStatus, undefined);
    assert.equal(product.merchantUrl, undefined);
  });
});

describe('Studio video details', () => {
  it('fetches metadata only for a supported video, using the provider thumbnail', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async (input: string) => {
      const youtube = input.startsWith('https://www.youtube.com/oembed?');
      return Response.json({
        title: youtube ? '  Video title  ' : 'Reel title',
        thumbnail_url: youtube ? 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg' : 'https://s.cdninstagram.com/test.jpg',
      });
    });
    assert.equal(await studioVideoMetadata('https://example.com/anything'), null);
    assert.equal(fetch.mock.callCount(), 0);
    assert.deepEqual(await studioVideoMetadata('https://youtu.be/abcdefghijk'), {
      title: 'Video title', thumbnail: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg',
    });
    assert.deepEqual(await studioVideoMetadata('https://www.instagram.com/reel/abcdef12345/'), {
      title: 'Reel title', thumbnail: 'https://s.cdninstagram.com/test.jpg',
    });
    assert.equal(videoPoster('https://i.ytimg.com.evil.com/product.jpg','youtube'), undefined);
  });

  it('keeps a video cover or an empty preview when providers restrict access', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 403 }));
    const yt = await studioVideoMetadata('https://youtube.com/shorts/abcdefghijk');
    assert.equal(yt?.thumbnail, 'https://img.youtube.com/vi/abcdefghijk/hqdefault.jpg');
    assert.equal(yt?.title, undefined);
    const ig = await studioVideoMetadata('https://www.instagram.com/reel/abcdefghijk/');
    assert.equal(ig?.thumbnail, undefined);
    assert.equal(ig?.title, undefined);
  });
});
