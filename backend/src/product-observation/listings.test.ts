import assert from 'node:assert/strict';import {test} from 'node:test';
import {qualifiedListings} from './listings';
import {readMerchantPageEvidence} from '../pipeline/merchantPageEvidence';
const expected={name:'Example Chocolate Ice Cream',brand:'Example'};
const url='https://blinkit.com/prn/example-chocolate-ice-cream/prid/123';
test('a readable search listing remains useful without asserting a merchant-page match',()=>{
 const rows=qualifiedListings(expected,[{url,pageRead:'UNAVAILABLE',discovery:{title:'Example Chocolate Ice Cream',provider:'recorded'}}]);
 assert.equal(rows.length,1);assert.equal(rows[0].label,'View listing');assert.match(rows[0].qualification,/variant and delivery/);
 assert.equal('price'in rows[0],false);
});
test('contradictory product or unsafe URL never becomes a qualified listing',()=>{
 assert.deepEqual(qualifiedListings(expected,[{url,pageRead:'READ',page:{title:'Other Vanilla Ice Cream',brand:'Other'},discovery:{title:'Example Chocolate Ice Cream',provider:'recorded'}}]),[]);
 assert.deepEqual(qualifiedListings(expected,[{url:'http://127.0.0.1/products/x',pageRead:'UNAVAILABLE',discovery:{title:'Example Chocolate Ice Cream',provider:'recorded'}}]),[]);
});

test('shows independently verified family listings when an observed variant is missing, but blocks conflicts', () => {
  const expected = {
    brand: 'Hawthorn Mill', name: 'Hawthorn Mill Briar Soap Vanilla', offerAttributes: [],
    attributes: [{ attribute: 'flavour', value: 'Vanilla', origin: 'source_text' as const }],
  };
  const url = 'https://hawthornmill.com/products/briar-soap';
  const input = { url, pageRead: 'READ' as const, page: { title: 'Hawthorn Mill Briar Soap' } };
  const options = { observedName: 'Hawthorn Mill Briar Soap' };
  assert.deepEqual(qualifiedListings(expected, [input], options).map(a => a.url), [url]);
  assert.equal(qualifiedListings(expected, [input], options)[0].verifiedExact, false);
  const exact = { ...input, page:{title:expected.name,brand:expected.brand,attributes:expected.attributes} };
  assert.equal(qualifiedListings(expected, [exact], {...options,includeVerifiedPages:true})[0]?.verifiedExact, true);
  const conflicting = { ...input, page: { ...input.page,
    attributes: [{ attribute: 'flavour', value: 'Peach', origin: 'source_text' as const }],
  } };
  assert.deepEqual(qualifiedListings(expected, [conflicting], options), []);
});

test('keeps the observed product line when relaxing a family listing', () => {
  const expected = { brand: 'Orchard Peak', name: 'Orchard Peak Trail Builder Protein', offerAttributes: [] };
  const entries = [
    { url: 'https://orchardpeak.com/products/protein-for-growing-kids', pageRead: 'UNAVAILABLE' as const,
      discovery: { title: 'Orchard Peak Protein for Growing Kids', provider: 'test' } },
    { url: 'https://orchardpeak.com/products/trail-protein', pageRead: 'UNAVAILABLE' as const,
      discovery: { title: 'Orchard Peak Trail Protein', provider: 'test' } },
    { url: 'https://www.amazon.in/live/video/1234', pageRead: 'UNAVAILABLE' as const,
      discovery: { title: 'Orchard Peak Trail Builder Protein', provider: 'test' } },
  ];
  assert.deepEqual(qualifiedListings(expected, entries, {
    observedName: 'Orchard Peak Protein', observedLine: 'Trail Builder',
  }).map(action => action.url), [entries[1]?.url]);
});

test('excludes an editorial scorecard even when it has Product markup', () => {
  const url = 'https://reviews.example/products/chocolate-ice-cream';
  const html = '<title>Example Chocolate Ice Cream | Score: 6.0/10</title>'
    + '<script type="application/ld+json">{"@type":"Product","name":"Example Chocolate Ice Cream"}</script>';
  const facts = readMerchantPageEvidence(html, url);
  assert.equal(facts.hasProductJsonLd, true);
  assert.equal(facts.editorialScorePage, true);
  assert.deepEqual(qualifiedListings(expected, [{
    url, pageRead: 'READ', page: { title: facts.name }, editorialScorePage: facts.editorialScorePage,
  }], { includeVerifiedPages: true }), []);
});
