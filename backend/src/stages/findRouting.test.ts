import { it } from 'node:test';
import assert from 'node:assert/strict';
import {
  captionCoverage,
  expectedCount,
  numberedSign,
  reconcileVenues,
  relevantProducts,
  routeIntent,
} from './findRouting';
import { placeMaySearch } from '../place/placeMaySearch';
import { matchPlaceIdentity } from '../place/placeIdentityMatch';
import { findings } from '../providers/video/geminiFindVideo';
import { buildFindVideoRequest } from '../providers/video/geminiRequest';
import type { ProductCandidate } from '../domain/types';

const both = { products: true, places: true };
const item = (name: string): ProductCandidate => ({
  name,
  brand: null,
  model: null,
  category: 'other',
  evidence: 'title',
  sources: ['METADATA'],
  confidence: 0.86,
});

it('recognizes list promises without interpreting prices and model numbers as counts', () => {
  assert.equal(expectedCount('3-watch collection under ₹10,000'), 3);
  assert.equal(expectedCount('Top three places'), 3);
  assert.equal(expectedCount('Sony WF-C710N and OnePlus Buds 4 under ₹10,000'), 0);
  assert.equal(expectedCount('Best 10,000 rupee phone'), 0);
});
it('allows a pinned venue with a color name, keeping generic labels out', () => {
  const [beige] = reconcileVenues([], '📍Beige - a restaurant in Bangalore');
  assert.equal(placeMaySearch({ ...beige!, city: 'Bangalore' }), true);
  assert.equal(placeMaySearch({ ...beige!, name: 'Cafe', city: 'Bangalore' }), false);
  assert.equal(
    matchPlaceIdentity({ ...beige!, city: 'Bangalore' }, [
      { name: 'Beige', city: 'Bengaluru', providerPlaceId: 'id' },
    ]).outcome,
    'resolved',
  );
});
it('keeps two branches and combines overlapping transcript and frame evidence', () => {
  const [row] = reconcileVenues([], '📍Aster - food');
  const merged = reconcileVenues(
    [
      { ...row!, city: 'Bangalore', sources: ['TRANSCRIPT'] },
      { ...row!, city: 'Bengaluru', locality: 'North', sources: ['OCR'] },
      { ...row!, locality: 'South' },
    ],
    '',
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0]?.locality, 'North');
  assert.deepEqual(merged[0]?.sources, ['TRANSCRIPT', 'OCR']);
  assert.equal(numberedSign('Sirka 11', ['Circa 11']), 'Circa 11');
  assert.equal(numberedSign('Sirka 11', ['Circa 12']), undefined);
});
it('preserves mixed shopping intent and avoids restaurant props', () => {
  assert.equal(routeIntent('Date night spots', both).venueOnly, true);
  assert.equal(relevantProducts([item('Floor lamp')], 'Date night spots', both).length, 0);
  assert.equal(relevantProducts([item('Sage dress')], 'Date night outfits', both).length, 1);
});
it('avoids counting a generic shot as another listed watch', () => {
  const picks = [item('G-Shock'), item('Dress watch'), item('Diver watch')];
  const visual = findings([
    {
      kind: 'product',
      item: 'watch',
      seconds: 73,
      visibleEvidence: 'black dial',
      landmarkFeatures: [],
      inscription: '',
      inscriptionLocation: '',
      brand: '',
      model: '',
      colour: '',
      material: '',
    },
  ]).products;
  assert.equal(relevantProducts([...picks, ...visual], '3-watch collection', both).length, 3);
  assert.equal(relevantProducts(visual, 'watch', both).length, 1);
});
it('retains v1 defaults while bounding long clips and sampling rate', () => {
  const meta = (s?: number) =>
    buildFindVideoRequest('abcdefghijk', both, '', s).contents[0]!.parts[0]!.videoMetadata!;
  assert.equal(meta().endOffset, '60s');
  assert.equal(meta(112).endOffset, '112s');
  assert.equal(meta(112).fps, 1);
  const venue = buildFindVideoRequest('abcdefghijk', { products: false, places: true }, '', 112);
  assert.equal(venue.contents[0]!.parts[0]!.videoMetadata!.fps * 112, 60);
  assert.equal(meta(240).endOffset, '180s');
});

it('ignores scores even when the denominator precedes a venue noun', () => {
  assert.equal(expectedCount('10/10 spot in Pune'), 0);
  assert.equal(expectedCount('9.5 out of 10 places. Top three cafes'), 3);
});
it('grounds visual stops only in a consistent city list', () => {
  const [base] = reconcileVenues([], '📍Aster - food');
  const row = { ...base!, sources: ['VISION'] as ['VISION'], city: null };
  const source = 'Best Food Spots in Amsterdam\nFavorite spot in #Amsterdam?';
  assert.equal(reconcileVenues([row], source)[0]?.city, 'Amsterdam');
  assert.ok(!reconcileVenues([row], source.split('\n')[0]!)[0]?.city);
  assert.ok(!reconcileVenues([row, { ...row, name: 'Otra', city: 'Paris' }], source)[0]?.city);
});
it('folds a bare category into one visual description and retains different styles', () => {
  const view = findings([
    {
      kind: 'product',
      item: 'Red sneakers',
      seconds: 1,
      visibleEvidence: 'red leather',
      landmarkFeatures: [],
      inscription: '',
      inscriptionLocation: '',
      brand: '',
      model: '',
      colour: 'red',
      material: '',
    },
  ]).products[0]!;
  const list = relevantProducts([item('Sneaker'), view], 'Sneaker', both);
  assert.deepEqual(
    list.map((r) => r.name),
    ['Red sneakers'],
  );
  assert.equal(
    relevantProducts([view, { ...view, name: 'White sneakers' }], 'Top 2 sneakers', both).length,
    2,
  );
});

it('requires multiple distinct names before a plural best-of venue list can finish', () => {
  assert.equal(routeIntent('Best Food Spots in Amsterdam', both).expected, 2);
  assert.equal(routeIntent('Best 5 Food Spots in Amsterdam', both).expected, 5);
  assert.equal(routeIntent('10/10 spot in Pune', both).expected, 0);
});

it('uses a focused list type as a search hint without rewriting an identity', () => {
  const rows = [{ ...item('Echo Aura 2'), brand: 'Echo', model: 'Aura 2' }, item('Other item')];
  const [lead] = relevantProducts(rows, 'Best earbuds this year', both);
  assert.equal(lead?.name, rows[0]?.name);
  assert.equal(typeof lead?.evidence === 'object' && lead.evidence.discoveryProductType, 'earbuds');
  assert.equal(relevantProducts(rows, 'earbuds vs headphones', both)[0]?.evidence, 'title');
});

it('assesses coverage independently of a model match and keeps a grounded list fast', () => {
  const rows = [
    { ...item('Acme A123'), model: 'A123' },
    { ...item('Acme B456'), model: 'B456' },
  ];
  const list = 'Acme A123: https://example.org/a\nAcme B456: https://example.org/b';
  assert.equal(captionCoverage('Top 2 earbuds', list, '', rows), 'supported');
  assert.equal(captionCoverage('Top 2 earbuds', list, '', rows.slice(0, 1)), 'unmatched_links');
  assert.equal(captionCoverage('Acme A123', 'Watch till the end', '', rows.slice(0, 1)), 'incomplete');
  assert.equal(captionCoverage('Acme A123', '', 'Actually this is a B456', rows.slice(0, 1)), 'conflict');
  assert.equal(captionCoverage('', '', '', []), 'missing');
  assert.equal(captionCoverage('Gear', 'Model: Acme A123', '', rows.slice(0, 1)), 'supported');
  assert.equal(captionCoverage('Gear', '1. Acme A123\n2. Acme B456', '', rows.slice(0, 1)), 'incomplete');
  const intent = routeIntent('Top 3 watches and 2 restaurants', both);
  assert.deepEqual([intent.expectedProducts, intent.expectedPlaces], [3, 2]);
});
