import { it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFindVideoRequest } from '../providers/video/geminiRequest';
import { findings, visualRows } from '../providers/video/geminiFindVideo';
import { targetProductFrames } from '../media/FrameExtractor';
import {
  relevantProducts,
  guardVideoGenerations,
  captionCoverage,
  expectedCount,
  needsProductRecovery,
} from './findRouting';
import { retainFindHypotheses } from './findEvidence';
import { toUserProductDraft } from '../content-source/processing/ContentSourceResolutionService';
import { mapExtractedProducts } from '../content-source/processing/mapCandidates';
import type { ContentSourceProductRecord } from '../content-source/domain/types';
import { hypothesisMayResolve } from '../content-source/processing/userAttachPolicy';
import { userIdentityExpectation } from '../product-intelligence/search/pdpSearchHints';
import { decideFindOffers } from '../product-observation/merchantActions';
import type { ResolveDraftResult } from '../product-intelligence/domain/types';

const scope = { products: true, places: true };
const base = {
  kind: 'product',
  item: 'wireless headphones',
  visibleEvidence: 'headphones on a desk',
  inscriptionLocation: 'headband',
};
const row = {
  ...base,
  seconds: 9,
  brand: 'JLab',
  model: 'JBuds Lux ANC',
  inscription: 'JLAB',
  spokenName: 'JLab JBuds Lux ANC',
  spokenBrand: 'JLab',
  spokenModel: 'JBuds Lux ANC',
};
const raw = [
  row,
  {
    ...base,
    seconds: 32,
    brand: 'Apple',
    model: 'AirPods Max 2',
    inscription: '',
    spokenName: 'AirPods Max 2',
  },
  {
    ...base,
    seconds: 58,
    brand: 'Sennheiser',
    model: 'Momentum 5 Wireless',
    inscription: 'MOMENTUM 5 Wireless',
    inscriptionLocation: 'packaging',
    spokenName: 'Sennheiser Momentum 5 Wireless',
    spokenBrand: 'Sennheiser',
    spokenModel: 'Momentum 5 Wireless',
  },
];
const title = 'Best wireless headphones 2026!!';
const parse = (records: unknown) => findings(visualRows(records, scope, 60, true)).products;
const reconcile = (records: unknown) =>
  relevantProducts(retainFindHypotheses([], parse(records)), title, scope);
const asRows = (products: ReturnType<typeof reconcile>) =>
  mapExtractedProducts({
    products,
    contentSourceId: 'id',
    processorVersion: 'fixture',
    extractionMethod: 'ai_extract',
  }).map((p, i) => ({ ...p, id: String(i) }) as ContentSourceProductRecord);
const expectation = (p: ContentSourceProductRecord) => userIdentityExpectation(toUserProductDraft(p));
it('leaves the default v1 spoken model filter intact', () => {
  assert.equal(visualRows([row], scope)[0]?.spokenModel, undefined);
  assert.equal(visualRows([row], scope, 60, true)[0]?.spokenModel, row.spokenModel);
});
it('keeps distinct named observations through routing, mapping, expectations and exact page qualification', () => {
  const products = reconcile(raw);
  assert.deepEqual(
    products.map((p) => p.name),
    raw.map((r) => r.spokenName),
  );
  assert.equal(needsProductRecovery(products, title, 0), false);
  assert.equal(relevantProducts(products, title, scope).length, 3);
  const candidates = asRows(products);
  assert.deepEqual(
    candidates.map((p) => [expectation(p).brand, expectation(p).model]),
    [
      ['JLab', 'JBuds Lux ANC'],
      [null, null],
      ['Sennheiser', 'Momentum 5 Wireless'],
    ],
  );
  for (const [i, p] of candidates.entries()) {
    const { brand, model, spokenName } = raw[i]!;
    const page = { title: spokenName + ' wireless headphones', brand, model };
    const url = 'https://www.amazon.in/dp/B012345678';
    const result: ResolveDraftResult = {
      draftId: p.id,
      resolutionStatus: 'UNRESOLVED',
      catalogProductId: null,
      merchantUrl: null,
      affiliateUrl: null,
      aiConfidence: 0.7,
      matchConfidence: null,
      decision: 'unresolved',
      reason: 'fixture',
      enqueueBackground: false,
      merchantEvidence: [
        { url, pageRead: 'READ', page },
        {
          url: 'https://www.amazon.in/dp/B012345679',
          pageRead: 'READ',
          page: { ...page, model: model + ' 2' },
        },
        {
          url: 'https://www.amazon.in/dp/B012345680',
          pageRead: 'NOT_ATTEMPTED',
          discovery: { provider: 'fixture', title: page.title },
        },
      ],
    };
    const offers = decideFindOffers(
      p.id,
      'IN',
      expectation(p),
      result,
      null,
      p.evidence.videoIdentityEvidence,
    );
    assert.deepEqual(
      offers.actions.map((a) => a.url),
      i === 1 ? [] : [url],
    );
  }
});
it('does not promote speech without a supporting mark or cross-wire simultaneous and conflicting products', () => {
  for (const change of [
    { inscription: '' },
    { inscription: 'Other', brand: 'Other' },
    { inscriptionLocation: 'background logo' },
    { spokenName: 'JLab JBuds Lux ANC 2' },
    { spokenModel: 'Wireless Headphones', spokenName: 'JLab Wireless Headphones' },
  ]) {
    const [p] = asRows(reconcile([{ ...row, ...change }]));
    assert.ok(!expectation(p!).model);
  }
  const simultaneous = reconcile([row, { ...raw[1], seconds: 9 }]);
  assert.ok(
    simultaneous.every((p) => typeof p.evidence === 'object' && !p.evidence.corroboratedVideoIdentity),
  );
});
it('retains two different spoken leads even if their generic descriptions agree', () => {
  const [a, b] = parse([raw[1], { ...raw[1], seconds: 43, spokenName: 'Studio Max 4' }]);
  assert.equal(relevantProducts(retainFindHypotheses([a!], [b!]), title, scope).length, 2);
  assert.equal(
    needsProductRecovery(
      parse([
        { ...base, seconds: 7 },
        { ...base, seconds: 11 },
      ]),
      title,
      0,
    ),
    true,
  );
  assert.equal(needsProductRecovery([], 'summer dress', 0), false);
});
it('keeps spoken labels searchable without treating numbers in speech as visual coverage', () => {
  const leads = reconcile(
    ['AirPods Max', 'Momentum 5 Wireless', 'Momentum 4 Wireless'].map((spokenName, i) => ({
      ...base,
      seconds: i + 1,
      spokenName,
      inscription: '',
    })),
  );
  assert.equal(leads[0]?.name, 'AirPods Max');
  assert.equal(needsProductRecovery(leads, title, 0), true);
  assert.ok(asRows(guardVideoGenerations(leads, [], title)).every((p) => !hypothesisMayResolve(p)));
});
it('blocks a shorter generation when a visible label contradicts it', () => {
  const p = { ...parse([row])[0]!, brand: 'DJI', model: 'Mic Mini' };
  const [blocked] = asRows(guardVideoGenerations([p], ['DJI MIC MINI 2']));
  assert.equal(hypothesisMayResolve(blocked!), false);
  assert.equal(captionCoverage('Roadster', 'Comment ‘link’ for details', '', []), 'promotion');
  assert.equal(expectedCount('5 Best Mics Under ₹10K'), 5);
});
it('reserves existing frame slots for label timestamps and keeps the original default clip density', () => {
  assert.deepEqual(
    targetProductFrames([1000, 8000, 16000, 31000, 50000], [9000, 9100, 32000, 54000], 60000),
    [1000, 9000, 16000, 32000, 50000],
  );
  const req = buildFindVideoRequest('abcdefghijk', scope, '');
  assert.deepEqual(req.contents[0]!.parts[0]!.videoMetadata, { startOffset: '0s', endOffset: '60s', fps: 1 });
});

it('folds one matching speech alias into visual evidence without collapsing explicit generations', () => {
  const visual = reconcile([
    row,
    { ...raw[1], inscription: 'AirPods Max 2', inscriptionLocation: 'overlay' },
    raw[2],
  ]);
  const mention = (brand: string, model: string): (typeof visual)[number] => ({
    name: brand + ' ' + model,
    brand,
    model,
    category: 'audio',
    confidence: 0.9,
    sources: ['TRANSCRIPT'],
    evidence: 'speech',
  });
  const merged = relevantProducts(
    [
      ...visual,
      mention('J-Lab', 'J-Buds Lux ANC'),
      mention('Apple', 'AirPods Max'),
      mention('Sennheiser', 'Momentum 5 Wireless Headphones'),
    ],
    title,
    scope,
  );
  assert.deepEqual(
    merged.map((p) => p.name),
    raw.map((r) => r.spokenName),
  );
  assert.ok(merged.every((p) => p.sources.includes('TRANSCRIPT')));
  assert.equal(relevantProducts([...visual, mention('Apple', 'AirPods Max 3')], title, scope).length, 4);
});
it('preserves unconfirmed device names for discovery but withholds unsupported generation offers', () => {
  const [lead] = asRows(
    guardVideoGenerations(
      [
        {
          ...parse([row])[0]!,
          brand: 'DJI',
          model: 'Mic Mini',
          sources: ['TRANSCRIPT'],
          evidence: {
            summary: 'speech',
            frames: [],
            frameCount: 0,
            logoHits: [],
            ocrMentions: false,
            transcriptMentions: true,
          },
        },
      ],
      [],
      'Best mic for creators',
    ),
  );
  assert.equal(hypothesisMayResolve(lead!), false);
});
it('separates an older model in a comparison from a uniquely matching later inscription', () => {
  const common = {
    ...base,
    spokenName: 'Sennheiser MOMENTUM 5 Wireless',
    spokenBrand: 'Sennheiser',
    spokenModel: 'Momentum 5',
    inscriptionLocation: 'packaging',
  };
  const products = reconcile(
    [4, 5].map((n) => ({ ...common, seconds: n * 10, model: 'MOMENTUM ' + n, inscription: 'MOMENTUM ' + n })),
  );
  const [older, current] = asRows(products);
  assert.equal(hypothesisMayResolve(older!), false);
  assert.equal(expectation(current!).model, 'MOMENTUM 5');
  assert.equal(expectation(current!).brand, 'Sennheiser');
});
it('shows an unmarked named family as possible only when the observation names the same manufacturer and model', () => {
  const [product] = asRows(
    guardVideoGenerations(
      reconcile([{ ...raw[1], visibleEvidence: 'Apple AirPods Max 2 headphones in silver' }]),
      [],
      title,
    ),
  );
  assert.equal(product!.model, null);
  assert.equal(expectation(product!).visualLookupOnly, true);
  assert.equal(expectation(product!).brand, 'Apple');
  assert.equal(hypothesisMayResolve(product!), true);
});
