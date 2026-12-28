import { it } from 'node:test';
import assert from 'node:assert/strict';
import { expectedCount, numberedSign, reconcileVenues, relevantProducts, routeIntent } from './findRouting';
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
  assert.equal(meta(112).fps * 112, 60);
  assert.equal(meta(240).endOffset, '180s');
});
