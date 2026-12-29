import assert from 'node:assert/strict';
import { it } from 'node:test';
import { qualifyMerchantEvidenceSet, type MerchantEvidenceInput } from './merchantEvidence';
import { decideFindOffers } from '../../product-observation/merchantActions';
import { readMerchantPageEvidence } from '../../pipeline/merchantPageEvidence';
import { pdpSearchHintsAls, userIdentityExpectation } from '../search/pdpSearchHints';
import type { ResolveDraftResult } from '../domain/types';
import { withFindBudget, planFindProducts, withProductBudget, admitProductRequest } from '../budget';

const expected = {
  visualMerchantPolicy: 2 as const,
  brand: 'JLab',
  model: 'JBuds Lux ANC',
  name: 'JLab JBuds Lux ANC',
  offerAttributes: [],
};
const title = 'JLab JBuds Lux ANC Over Ear Headphones Graphite';
const url = 'https://www.amazon.in/dp/B0CRM4Q1W1';
const page: MerchantEvidenceInput = { url, pageRead: 'READ', page: { title } };
const actions = (
  inputs: MerchantEvidenceInput[],
  identity: Parameters<typeof decideFindOffers>[2] = expected,
) =>
  decideFindOffers(
    'id',
    'IN',
    identity,
    { merchantEvidence: inputs } as ResolveDraftResult,
    null,
    'gemini_visual',
  ).actions;
it('qualifies a complete model on a product page, without changing legacy video policy', () => {
  assert.equal(actions([page]).length, 1);
  assert.equal(actions([page], { ...expected, visualMerchantPolicy: undefined }).length, 0);
  assert.equal(
    actions([{ ...page, page: { title, brand: 'JLab', model: expected.model } }], {
      ...expected,
      visualMerchantPolicy: undefined,
    }).length,
    1,
  );
  assert.equal(actions([{ ...page, pageRead: 'UNAVAILABLE' }]).length, 0);
  assert.equal(
    actions([{ ...page, pageRead: 'NOT_ATTEMPTED', discovery: { provider: 'search', title } }]).length,
    0,
  );
});
it('keeps references, variant conflicts, accessories and lookalike destinations out of commerce', () => {
  for (const bad of [
    { ...page, url: 'https://help.jlab.com/pages/jbuds-lux-anc-product-support' },
    { ...page, url: 'https://www.jlab.com/products/jbuds-lux-anc-manual' },
    { ...page, page: { title, model: 'JBuds Lux ANC 2' } },
    { ...page, page: { title, brand: 'Wrong' } },
    { ...page, page: { title: 'Replacement cushions for JLab JBuds Lux ANC' } },
    { ...page, page: { title: 'JLab JBuds Lux ANC 2 Headphones' } },
    { ...page, page: { title: 'JLab JBuds Lux ANC Pro' } },
    { ...page, page: { title: 'JLab JBuds Lux' }, discovery: { provider: 'search', title } },
    { ...page, page: { title: 'JBuds Lux ANC' }, url: 'https://jlab.com.other.org/products/test' },
  ])
    assert.equal(actions([bad]).length, 0, JSON.stringify(bad));
});
it('checks pages before the display cap and groups repeated merchant destinations', () => {
  const hits = Array.from({ length: 4 }, (_, i) => ({
    url: 'https://www.amazon.in/dp/B0CRM4Q1W' + i,
    pageRead: 'NOT_ATTEMPTED' as const,
    discovery: { provider: 'search', title },
  }));
  const store = { ...page, url: 'https://www.jlab.com/products/jbuds-lux-anc-headphones-graphite' };
  assert.deepEqual(
    actions([...hits, page, { ...page, url: 'https://www.amazon.in/dp/B0CRM4Q1W9' }, store]).map(
      (a) => a.merchant,
    ),
    ['amazon.in', 'jlab.com'],
  );
  assert.equal(qualifyMerchantEvidenceSet(expected, hits)[0]?.reason, 'independent_merchant_page_required');
});
it('labels other colours, keeps unmarked model leads distinct from exact matches and rejects conflicting generations', () => {
  const hint = userIdentityExpectation({
    draftId: 'air',
    externalId: 'air',
    confidence: 0.7,
    name: 'AirPods Max 2',
    model: 'AirPods Max 2',
    evidence: { visualMerchantPolicy: 2, videoIdentityEvidence: 'gemini_visual' },
  });
  assert.equal(hint.brand, 'Apple');
  const air = { ...page, page: { title: 'Apple AirPods Max 2 Midnight' } };
  const [offer] = actions([air], {
    ...hint,
    observedColour: { attribute: 'colour', origin: 'observed', value: 'silver' },
  });
  assert.equal(offer?.verifiedExact, false);
  assert.match(offer?.qualification ?? '', /another colour|check colour/i);
  assert.equal(actions([{ ...air, page: { title: 'Apple AirPods Max 1' } }], hint).length, 0);
  assert.equal(actions([air], { ...hint, visualLookupOnly: true })[0]?.verifiedExact, false);
});
it('keeps specification model names separate from merchant schema and ignores ambiguous headings', () => {
  const html = '<h1>Headphones</h1><table><tr><th>Model Name</th><td>X123</td></tr></table>';
  assert.equal(readMerchantPageEvidence(html, url).findModel, undefined);
  pdpSearchHintsAls.run(expected, () => {
    assert.equal(readMerchantPageEvidence(html, url).findModel, 'X123');
    assert.equal(readMerchantPageEvidence(html + html, url).findModel, undefined);
    assert.equal(readMerchantPageEvidence(html, url).model, undefined);
  });
});
it('reserves at least one page per remaining eligible product within the original six reads', async () => {
  await withFindBudget(async () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    planFindProducts(ids);
    const reads = [];
    for (const id of ids)
      reads.push(
        await withProductBudget(
          id,
          true,
          async () => [1, 2, 3].filter(() => admitProductRequest('pages')).length,
        ),
      );
    assert.deepEqual(reads, [2, 1, 1, 1, 1]);
  });
});
it('recovers a usable retailer when a generic page match fails the visual model check', async () => {
  const { TavilyEnrichedPdpSearchStrategy } = await import('../search/TavilyEnrichedPdpSearchStrategy');
  const { MerchantEnrichmentService } = await import('../enrichment/MerchantEnrichmentService');
  const queries: string[] = [],
    reads: string[] = [];
  const retailer = 'https://www.amazon.in/dp/B0CRM4Q1W1';
  const strategy = new TavilyEnrichedPdpSearchStrategy(
    {
      name: 'serper',
      async search(query) {
        queries.push(query);
        const urls =
          queries.length === 1
            ? [
                'https://help.jlab.com/pages/jbuds-lux-anc-product-support',
                'https://www.jlab.com/products/jbuds-lux-anc',
              ]
            : [retailer];
        return {
          kind: 'Succeeded',
          provider: 'serper',
          candidates: urls.map((merchantUrl) => ({
            merchantUrl,
            title,
            merchant: new URL(merchantUrl).hostname,
            score: 1,
            image: null,
          })),
        };
      },
    },
    new MerchantEnrichmentService({
      name: 'fixture',
      async extract({ merchantUrl }) {
        reads.push(merchantUrl);
        return {
          merchantUrl,
          title,
          brand: 'JLab',
          identitySource: 'merchant_html',
          pageRead: 'READ',
          pageEvidence: {
            hasProductJsonLd: true,
            hasAddToCart: true,
            name: title,
            brand: 'JLab',
            model: merchantUrl === retailer ? undefined : 'JBuds Lux ANC 2',
          },
        };
      },
    }),
    'fixture',
    'fixture',
  );
  const results = await pdpSearchHintsAls.run(expected, () =>
    strategy.search(title, {
      enrichAllCommerce: true,
      maxAdditionalMerchantOffers: 3,
      commerceCountry: 'IN',
    }),
  );
  assert.ok(queries.length > 1);
  assert.equal(reads.length, 2);
  assert.equal(results.kind, 'Succeeded');
  if (results.kind === 'Succeeded')
    assert.deepEqual(
      actions(results.merchantEvidence ?? []).map((a) => a.url),
      [retailer],
    );
});

it('v2 accepts spacing in an exact alphanumeric microphone code but rejects variants', () => {
  const identity = { ...expected, name: 'SE Electronics X1A', brand: 'SE Electronics', model: 'X1A' };
  const match = (model: string) =>
    qualifyMerchantEvidenceSet(identity, [
      {
        url,
        pageRead: 'READ',
        page: { brand: identity.brand, model, title: identity.brand + ' ' + model + ' Microphone' },
      },
    ])[0].usable;
  assert.equal(match('X1 A'), true);
  for (const other of ['X1 B', 'X1 A Pro', 'X1', 'X11 A']) assert.equal(match(other), false);
});
