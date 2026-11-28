import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AiDraftInput } from '../domain/types';
import { ProductNormalizer } from '../normalizer/ProductNormalizer';
import { buildProductSearchQuery } from './ProductSearchQueryBuilder';

describe('ProductSearchQueryBuilder', () => {
  it('prioritizes brand/model and adds bounded multimodal context', () => {
    const draft: AiDraftInput = {
      draftId: 'd',
      externalId: 'e',
      name: 'Running Shoe',
      brand: 'Nike',
      model: 'Air Max 95',
      category: 'shoes',
      confidence: 0.9,
      evidence: {
        summary: 'Black shoe with Air Max branding visible near the heel',
        logoHits: ['Nike'],
        ocrMentions: true,
      },
      videoTitle: 'Best black running shoes for daily use',
    };
    const result = buildProductSearchQuery(draft, new ProductNormalizer().normalize(draft));
    assert.match(result.query, /Nike/i);
    assert.match(result.query, /Air Max 95/i);
    assert.ok(result.terms.length <= 9);
    assert.equal(result.query, buildProductSearchQuery(draft, new ProductNormalizer().normalize(draft)).query);
  });

  it('does not emit a bare category query', () => {
    const draft: AiDraftInput = {
      draftId: 'd',
      externalId: 'e',
      name: 'Sony WH-1000XM6',
      brand: 'Sony',
      model: 'WH-1000XM6',
      category: 'headphones',
      confidence: 0.9,
    };
    const result = buildProductSearchQuery(draft, new ProductNormalizer().normalize(draft));
    assert.notEqual(result.query, 'headphones');
    assert.notEqual(result.query, 'electronics');
    assert.match(result.query, /sony\s+wh\s+1000xm6/i);
  });

  it('removes noisy extraction words from the query', () => {
    const draft: AiDraftInput = {
      draftId: 'd',
      externalId: 'e',
      name: 'Adidas Messi Signature Boots titled Rating product',
      brand: 'Adidas',
      model: 'F50',
      category: 'boots',
      confidence: 0.9,
      videoTitle: 'Best official product review video',
    };
    const result = buildProductSearchQuery(draft, new ProductNormalizer().normalize(draft));

    assert.match(result.query, /Adidas/i);
    assert.match(result.query, /F50/i);
    assert.doesNotMatch(result.query, /\b(titled|rating|product|review|video|best|official)\b/i);
    assert.ok(result.terms.length <= 6);
  });

  it('preserves Samsung product identity while removing video descriptors', () => {
    const draft: AiDraftInput = {
      draftId: 'samsung-fold',
      externalId: 'youtube-vjiXY7e0rsU',
      name: 'Galaxy Z Fold 8',
      brand: 'Samsung',
      model: 'Galaxy Z Fold 8',
      category: 'unknown',
      confidence: 1,
      reasoning:
        'The video is an unboxing of the Samsung Galaxy Z Fold 8 smartphone.',
      evidence: {
        summary: 'The product is explicitly mentioned in the title and description.',
      },
      videoTitle:
        "Samsung Galaxy Z Fold 8 Unboxing | First Look at Samsung's New Foldable | ASMR",
    };

    const result = buildProductSearchQuery(
      draft,
      new ProductNormalizer().normalize(draft),
    );

    assert.equal(result.query, 'Samsung Galaxy Z Fold 8');
    assert.doesNotMatch(result.query, /\b(asmr|unboxing|first look)\b/i);
  });
});

it('searches for a grounded family before optional offer details', () => {
  const draft: AiDraftInput = {
    draftId: 'family-query',
    externalId: 'family-query',
    name: 'Fjord Leaf Cedar Hand Wash 200 ml',
    brand: 'Fjord Leaf',
    category: 'beauty',
    confidence: .94,
    evidence: { observation: {
      version: 1, productType: 'Hand Wash', productLine: 'Cedar',
      attributes: [
        { attribute: 'net_quantity', value: '200 ml', origin: 'source_text' },
        { attribute: 'concentration', value: '5%', origin: 'source_text' },
      ],
    } },
  };
  const normalized = new ProductNormalizer().normalize(draft);
  const primary = buildProductSearchQuery(draft, normalized, { identityFirst: true });
  assert.match(primary.query, /Fjord Leaf Cedar Hand Wash/i);
  assert.match(primary.query, /\b5\b/);
  assert.doesNotMatch(primary.query, /\b200 ml\b/i);
  assert.match(buildProductSearchQuery(draft, normalized, { merchantOnly: true }).query, /\b200 ml\b/i);
});
