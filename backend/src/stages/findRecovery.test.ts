import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProductCandidate } from '../domain/types';
import { reconcileProducts } from './reconcileProducts';
import { relevantProducts } from './findRouting';
import { videoVersion } from './findVideoPolicy';
import { resolveFindBatch } from '../content-source/processing/ContentSourceResolutionService';
import { withProductBudget, withFindBudget, admitProductRequest } from '../product-intelligence/budget';
import { buildProductSearchQuery } from '../product-intelligence/search/ProductSearchQueryBuilder';
import { ProductNormalizer } from '../product-intelligence/normalizer/ProductNormalizer';
import { discoveryDestination } from '../shopping/discoveryDestination';
import { mapExtractedProducts } from '../content-source/processing/mapCandidates';

const watch = (name: string, brand: string | null, model: string | null): ProductCandidate => ({
  name,
  brand,
  model,
  category: 'electronics',
  sources: ['TRANSCRIPT'],
  confidence: 0.8,
  evidence: '',
});
test('reconcile speech and visual descriptions only with an unambiguous anchor', () => {
  const a = watch('Timex Heritage Small Seconds Watch', 'Timex', 'Heritage');
  const b = {
    ...watch('Timex Heritage small-seconds dress watch', 'Timex', null),
    sources: ['VISION'] as ProductCandidate['sources'],
  };
  const result = reconcileProducts([a, b]);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].sources, ['TRANSCRIPT', 'VISION']);
  assert.equal(reconcileProducts([a, { ...b, model: 'Heritage 2' }]).length, 2);
  assert.equal(reconcileProducts([a, { ...b, name: 'Timex Heritage Small Seconds Watch Pro' }]).length, 2);
  assert.equal(reconcileProducts([a, b, { ...a, model: 'Small Seconds' }]).length, 3);
  assert.equal(reconcileProducts([a, { ...b, merchantUrl: 'https://example.com/watch' }]).length, 2);
  const c = watch('Braun Wristwatch', 'Braun', null);
  assert.equal(
    reconcileProducts([c, { ...watch('Braun analog wristwatch', null, null), sources: ['VISION'] }]).length,
    1,
  );
  assert.equal(
    reconcileProducts([
      watch('Casio Edifice AFR Chronograph Watch', 'Casio', 'Edifice AFR'),
      watch('Casio Edifice AFR Chronograph Watch', 'Casio', 'AFR'),
    ]).length,
    1,
  );
});
test('different colours, generations and ambiguous descriptors remain independently searchable', () => {
  const a = watch('Casio A100 silver watch', 'Casio', 'A100');
  for (const name of ['Casio A100 red watch', 'Casio A100 silver watch 2', 'Casio A100 silver watch strap']) {
    assert.equal(reconcileProducts([a, { ...a, name }]).length, 2);
  }
});
test('brand and short alphanumeric model survive discovery and projection', () => {
  for (const [brand, model] of [
    ['Citizen', 'BI-5120'],
    ['sE Electronics', 'X1 A'],
  ]) {
    const name = brand + ' ' + model;
    const [mapped] = mapExtractedProducts({
      contentSourceId: 'id',
      products: [watch(name, brand, model)],
      extractionMethod: 'ai_extract',
      processorVersion: 'v2',
    });
    assert.equal(mapped.evidence.discoveryEligible, true);
    assert.ok(discoveryDestination({ name, brand, country: 'IN' }));
  }
  for (const name of ['BI-5120', 'Citizen 5120', 'Citizen X', 'Citizen 99'])
    assert.equal(
      discoveryDestination({ name, brand: name.startsWith('Citizen') ? 'Citizen' : null, country: 'IN' }),
      null,
    );
});
test('reserve explicit reference punctuation on v2 consumer searches', async () => {
  const draft = {
    draftId: 'x',
    externalId: 'r',
    name: 'Casio EFR-526',
    model: 'EFR-526',
    brand: 'Casio',
    category: 'electronics',
    confidence: 0.91,
  };
  const query = () =>
    buildProductSearchQuery(draft, new ProductNormalizer().normalize(draft), { identityFirst: true });
  const original = query().query;
  const run = (consumer: boolean) =>
    videoVersion.run('v2', () => withProductBudget('x', consumer, async () => query().query));
  assert.match(await run(true), /EFR-526/);
  assert.equal(await run(false), original);
});
test('bounded concurrent resolves drain failures and retain request limits', async () => {
  let active = 0,
    peak = 0,
    calls = 0;
  const delay = () => new Promise((resolve) => setTimeout(resolve, 5));
  await withFindBudget(() =>
    resolveFindBatch([...Array(12).keys()], true, (i) =>
      withProductBudget(String(i), true, async () => {
        peak = Math.max(++active, peak);
        if (admitProductRequest('searches')) calls++;
        await delay();
        active--;
      }),
    ),
  );
  assert.equal(calls, 6);
  assert.equal(peak, 2);
  const done: number[] = [];
  await assert.rejects(
    resolveFindBatch([0, 1, 2], true, async (i) => {
      if (!i) throw Error('stop');
      await delay();
      done.push(i);
    }),
  );
  assert.deepEqual(done, [1]);
});
test('grounded visual details improve the fallback without inventing identity', () => {
  const r = watch('watch', null, null);
  r.sources = ['VISION'];
  r.evidence = {
    summary: '',
    frames: [],
    frameCount: 0,
    logoHits: [],
    transcriptMentions: false,
    ocrMentions: false,
    attributes: [{ attribute: 'colour', value: 'brown', origin: 'observed', frameIndex: 0 }],
  };
  const [out] = relevantProducts([r], 'An outfit', { places: false, products: true });
  assert.equal(out.name, 'brown watch');
  assert.equal(out.brand, null);
  assert.equal(out.model, null);
});
import { lacksCommerceEvidence } from '../product-intelligence/search/TavilyEnrichedPdpSearchStrategy';
test('a matching recipe headline is insufficient for a Find offer', async () => {
  const page = {
    merchantUrl: 'https://cravingsjournal.com/apple-pie-a-la-mode/',
    pageRead: 'READ',
    title: 'Apple Pie Ice Cream',
    pageEvidence: {},
  } as Parameters<typeof lacksCommerceEvidence>[0];
  assert.equal(lacksCommerceEvidence(page), false);
  await videoVersion.run('v2', () =>
    withProductBudget('recipe', true, async () => {
      assert.equal(lacksCommerceEvidence(page), true);
      for (const flag of ['hasProductJsonLd', 'hasAddToCart'])
        assert.equal(
          lacksCommerceEvidence({ ...page, pageEvidence: { ...page.pageEvidence!, [flag]: true } }),
          false,
        );
    }),
  );
});
test('watch descriptors reconcile with a single model across unknown categories', () => {
  for (const [brand, model, trait] of [
    ['Casio', 'Edifice AFR', 'Chronograph'],
    ['Boderry', 'Voyager', 'Field'],
  ]) {
    const a = watch(brand + ' ' + model + ' Watch', brand, model);
    const b = {
      ...watch(brand + ' ' + model + ' ' + trait + ' Watch', brand, model + ' ' + trait),
      category: 'unknown' as const,
    };
    assert.equal(reconcileProducts([a, b]).length, 1);
  }
});
test('spoken model and visual watch title agree even when the brand includes the line', () => {
  for (const [name, brand, model, detail, visualBrand] of [
    ['Casio Edifice AFR', 'Casio', 'AFR', 'Chronograph Watch', 'Casio Edifice'],
    ['Boderry Voyager', 'Boderry', 'Voyager', 'Field Watch', 'BODERRY'],
  ]) {
    const a = watch(name, brand, model);
    const b = {
      ...watch(name + ' ' + detail, visualBrand, model),
      sources: ['VISION'] as ProductCandidate['sources'],
    };
    assert.equal(reconcileProducts([a, b]).length, 1);
    assert.equal(reconcileProducts([a, { ...b, brand: 'Other' }]).length, 2);
    assert.equal(reconcileProducts([a, { ...b, name: b.name + ' strap' }]).length, 2);
  }
});

import { planFindProducts, findUsage } from '../product-intelligence/budget';
import { photoReference } from '../product-observation/modelPhoto';
import { privateImageContext } from '../user-import/media/privacy';
test('adaptive budgets reserve first attempts across concurrent work and retain hard bounds', async () => {
  for (const [version, privateImage, searches, pages] of [
    ['v2', false, 16, 24],
    ['v1', false, 6, 6],
    ['v2', true, 6, 6],
  ] as const) {
    const ids = Array.from({ length: 12 }, (_, i) => String(i));
    await videoVersion.run(version, () =>
      privateImageContext.run(privateImage, () =>
        withFindBudget(async () => {
          planFindProducts(ids);
          const use = (id: string) =>
            withProductBudget(id, true, async () => {
              for (let n = 0; n < 5; n++) {
                admitProductRequest('searches');
                admitProductRequest('pages');
              }
            });
          await resolveFindBatch(ids, true, use);
          const totals = ids.map(findUsage);
          assert.equal(
            totals.reduce((n, r) => n + r.pages, 0),
            pages,
          );
          assert.equal(
            totals.reduce((n, r) => n + r.searches, 0),
            searches,
          );
          if (searches > 6)
            assert.ok(
              totals.every((r) => r.searches >= 1 && r.pages >= 1 && r.searches <= 3 && r.pages <= 4),
            );
          planFindProducts(ids);
          await use(ids[0]!);
          assert.deepEqual(ids.map(findUsage), totals);
        }),
      ),
    );
  }
});
test('photo lookups accept explicit single-word models and branded fallback titles without offers', () => {
  const row = {
    id: 'x',
    title: 'Boderry Voyager',
    imageUrl: null,
    discoverySeed: { brand: 'Boderry', model: 'Voyager' },
  };
  assert.equal(photoReference(row)?.model, 'Voyager');
  assert.equal(
    photoReference({ ...row, title: 'Boderry A-100', discoverySeed: { brand: 'Boderry' } })?.model,
    'A-100',
  );
  assert.equal(photoReference({ ...row, discoverySeed: { brand: 'Boderry', model: 'watch' } }), null);
});
test('unique coded sub-brand and parent mentions reconcile without collapsing other models', () => {
  const a = watch('G-Shock G82100 Classic', 'G-Shock', 'G82100');
  const b = watch('G-Shock G82100 Classic Green Watch', 'Casio G-Shock', 'G82100');
  assert.equal(reconcileProducts([a, b]).length, 1);
  assert.equal(reconcileProducts([a, { ...b, model: 'G82101' }]).length, 2);
});
import { guardVideoGenerations } from './findRouting';
test('a full branded OCR line permits identifier lookup only, never a caption or conflicting model', () => {
  const p = watch('Example Mic Mini 2', 'Example', 'Mic Mini 2');
  p.sources = ['OCR'];
  p.evidence = {
    summary: '',
    frames: [],
    frameCount: 0,
    logoHits: [],
    transcriptMentions: false,
    ocrMentions: true,
    identification: { kind: 'possible', reason: 'exact_style_unconfirmed', version: 1 },
  };
  const check = (lines: string[]) => guardVideoGenerations([p], [p.name, ...lines], '', lines)[0]?.evidence;
  assert.equal((check([p.name]) as typeof p.evidence).videoIdentityEvidence, 'identifier_only');
  for (const lines of [[], ['Mic Mini 2'], ['Example Mic Mini 2 3']])
    assert.equal((check(lines) as typeof p.evidence).videoIdentityEvidence, undefined);
});
test('caption-only audience suffix does not duplicate a grounded product or hide a different variant', () => {
  const p = {
    ...watch('Roadster Flip Flop For Men', null, null),
    sources: ['METADATA'] as ProductCandidate['sources'],
  };
  const v = watch('Roadster Flip Flop', 'Roadster', null);
  const select = (other: ProductCandidate) =>
    relevantProducts([p, other], p.name, { places: false, products: true });
  assert.deepEqual(
    select(v).map((r) => r.name),
    [v.name],
  );
  assert.equal(select({ ...v, name: v.name + ' for Women' }).length, 2);
});
test('a bare metadata watch stays searchable until a more specific grounded view exists', () => {
  const bare = { ...watch('Wristwatch', null, null), sources: ['METADATA'] as ProductCandidate['sources'] };
  const named = watch('Timex Heritage Watch', 'Timex', 'Heritage');
  const project = (rows: ProductCandidate[]) =>
    relevantProducts(rows, 'Watches', { products: true, places: false });
  assert.equal(project([bare]).length, 1);
  assert.deepEqual(
    project([bare, named]).map((p) => p.name),
    [named.name],
  );
});
