import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { fetchProductAiReview } from '@/src/services/productAiReviewApi';

describe('productAiReviewApi', () => {
  it('returns unavailable when product id is missing', async () => {
    const result = await fetchProductAiReview('  ');
    assert.equal(result.status, 'unavailable');
    if (result.status === 'unavailable') {
      assert.equal(result.reason, 'missing_product_id');
    }
  });

  it('uses only the backend for an available review', async (t) => {
    const previous = process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;
    process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL = 'https://backend.example';
    t.after(() => {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;
      else process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL = previous;
    });
    t.mock.method(globalThis, 'fetch', async (url: string) => {
      assert.equal(url, 'https://backend.example/products/cp-real/ai-review');
      return Response.json({ status: 'available', summary: 'Backend review',
        pros: ['Comfort'], sources: [{ name: 'Editorial review', url: 'https://example.com/review' }] });
    });
    const result = await fetchProductAiReview('cp-real');
    assert.equal(result.status, 'available');
    if (result.status === 'available') assert.equal(result.summary.overview, 'Backend review');
  });
});
