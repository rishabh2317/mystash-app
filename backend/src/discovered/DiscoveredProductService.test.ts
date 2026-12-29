import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DiscoveredProductDraft } from '../product-intelligence/domain/types';
import { DiscoveredProductService } from './DiscoveredProductService';
import { InMemoryDiscoveredProductRepository } from './InMemoryDiscoveredProductRepository';

function draft(partial: Partial<DiscoveredProductDraft> = {}): DiscoveredProductDraft {
  return {
    name: 'Mystery Gadget',
    brand: 'Acme',
    model: 'GX1',
    category: 'gadgets',
    imageUrl: null,
    price: '10',
    currency: 'USD',
    merchant: null,
    merchantUrl: null,
    identityKey: 'n_sameidentitykey000000000001',
    metadata: {},
    matchConfidence: 0.4,
    completeness: null,
    ...partial,
  };
}

describe('DiscoveredProductService', () => {
  it('reuses a row when identity is already stored', async () => {
    const repo = new InMemoryDiscoveredProductRepository();
    const service = new DiscoveredProductService(repo);
    const first = await service.getOrCreate(draft(), 'v1');
    const second = await service.getOrCreate(draft({ name: 'Mystery Gadget refreshed' }), 'v1');
    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(second.record.id, first.record.id);
    assert.equal(repo.products.size, 1);
  });

  it('never writes catalog_product_id on create', async () => {
    const repo = new InMemoryDiscoveredProductRepository();
    const service = new DiscoveredProductService(repo);
    const { record } = await service.getOrCreate(draft(), 'v1');
    assert.equal(record.catalogProductId, null);
  });

  it('backfills imageUrl on reuse when existing is null and draft has http image', async () => {
    const repo = new InMemoryDiscoveredProductRepository();
    const service = new DiscoveredProductService(repo);
    const first = await service.getOrCreate(draft({ imageUrl: null }), 'v1');
    assert.equal(first.record.imageUrl, null);
    const second = await service.getOrCreate(
      draft({ imageUrl: 'https://cdn.example.com/gadget.jpg' }),
      'v1',
    );
    assert.equal(second.created, false);
    assert.equal(second.record.id, first.record.id);
    assert.equal(second.record.imageUrl, 'https://cdn.example.com/gadget.jpg');
  });

  it('never overwrites an existing imageUrl on reuse', async () => {
    const repo = new InMemoryDiscoveredProductRepository();
    const service = new DiscoveredProductService(repo);
    const first = await service.getOrCreate(
      draft({ imageUrl: 'https://cdn.example.com/original.jpg' }),
      'v1',
    );
    const second = await service.getOrCreate(
      draft({ imageUrl: 'https://cdn.example.com/newer.jpg' }),
      'v1',
    );
    assert.equal(second.created, false);
    assert.equal(second.record.id, first.record.id);
    assert.equal(second.record.imageUrl, 'https://cdn.example.com/original.jpg');
  });

  it('ignores non-http draft images on reuse backfill', async () => {
    const repo = new InMemoryDiscoveredProductRepository();
    const service = new DiscoveredProductService(repo);
    await service.getOrCreate(draft({ imageUrl: null }), 'v1');
    const second = await service.getOrCreate(draft({ imageUrl: '/relative/path.jpg' }), 'v1');
    assert.equal(second.record.imageUrl, null);
  });
});

it('fills missing verified facts on reuse, preserving stronger data and rejecting different parts', async () => {
  const service = new DiscoveredProductService(new InMemoryDiscoveredProductRepository());
  const shared = draft({
    merchantUrl: 'https://shop.example.org/p/1',
    metadata: { specifications: { Memory: '16 GB' }, sentinel: true },
  });
  const first = await service.getOrCreate(shared);
  const photo = 'https://cdn.example.org/image.jpg';
  const patch = {
    ...shared,
    imageUrl: photo,
    metadata: {
      specifications: { Memory: '4 GB', Width: '20 cm' },
      find_product_facts: { brand: 'Acme', mpn: 'GX100' },
      field_provenance: {
        heroImage: { source: 'merchant', value: photo },
        'specifications.Width': { source: 'icecat', value: '20 cm' },
      },
    },
  };
  const { record } = await service.getOrCreate(patch);
  assert.equal(record.id, first.record.id);
  assert.equal(record.imageUrl, photo);
  assert.equal(record.metadata.sentinel, true);
  assert.deepEqual(record.metadata.specifications, { Memory: '16 GB', Width: '20 cm' });
  const other = await service.getOrCreate({
    ...patch,
    metadata: { find_product_facts: { mpn: 'GX101', gtin: '5397184119709' } },
  });
  assert.deepEqual(other.record.metadata, record.metadata);
});
