import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canRetryFindSaving, findDetailRows, findDetailStatus, findPlaceDestination, findSuggestionCounts } from './findDetail';
import { feedShopPresentation, shoppableProductOffers } from './feedShop';
import { findFixture, findDetailFixture } from './findTestFixtures';

test('Find detail status distinguishes pending, progressive, saved, empty and failure without claiming premature success', () => {
  const item=findFixture();
  item.outcome={...item.outcome,result:'pending',extractionActive:false,foundProducts:0,foundPlaces:0,savedProducts:0,savedPlaces:0,stashSync:'pending'};
  item.outcome.canRetrySaving=true;
  assert.equal(canRetryFindSaving(item),false);
  assert.match(findDetailStatus(item).label,/got your Find/);
  assert.equal(findDetailStatus(item).tone,'queued');
  item.outcome.extractionActive=true;
  assert.equal(findDetailStatus(item).tone,'working');
  assert.match(findDetailStatus(item).label,/see what/);
  item.outcome.foundPlaces=1;
  assert.match(findDetailStatus(item).label,/spotted/);
  item.outcome.extractionActive=false;item.outcome.result='found';
  assert.match(findDetailStatus(item).label,/ready/);
  item.outcome.stashSync='complete';
  assert.doesNotMatch(findDetailStatus(item).message,/Stash/);
  item.outcome.savedPlaces=1;
  assert.match(findDetailStatus(item).message,/saved finds/);
  assert.equal(findDetailStatus(item).tone,'success');
  item.outcome={...item.outcome,result:'empty',foundPlaces:0,savedPlaces:0};
  assert.match(findDetailStatus(item).label,/Nothing/);
  item.outcome={...item.outcome,result:'failed'};
  assert.match(findDetailStatus(item).label,/snag/);
  assert.equal(findDetailStatus(item).tone,'error');
  item.outcome.stashSync='failed';
  assert.equal(canRetryFindSaving(item),true);
  item.outcome.canRetrySaving=false;
  assert.equal(canRetryFindSaving(item),false);
});
test('place destinations require matching attribution or canonical identity', () => {
  const place={kind:'unresolved' as const,id:'lead',name:'Cafe',locationContext:null,uncertainty:'unconfirmed' as const,destination:{kind:'google_search' as const,query:'Cafe',url:'https://www.google.com/search?q=Cafe'},image:null,sources:[{userImportId:'import-a',contentSourceId:'source',contentSourcePlaceId:'result',addedAt:'2026-01-01'}]};
  assert.equal(findPlaceDestination([place],'import-a','result')?.url,place.destination.url);
  assert.equal(findPlaceDestination([place],'import-b','result'),null);
  assert.equal(findPlaceDestination([{...place,destination:{...place.destination,url:'javascript:alert(1)'}}],'import-a','result'),null);
});
test('existing shopping presentation still filters non-purchasable offers', () => {
  assert.equal(feedShopPresentation(0),'fallback');assert.equal(feedShopPresentation(1),'direct');assert.equal(feedShopPresentation(2),'sheet');
  assert.deepEqual(shoppableProductOffers([{id:'1',merchant:'A',price:null,currency:null,availability:null,action:'buy'},{id:'2',merchant:'B',price:null,currency:null,availability:null,action:'none'}]).map(offer=>offer.id),['1']);
});
test('catalog shopping preserves discovered and similar identities without promoting suggestions', () => {
  const detail=findDetailFixture(); const rows=findDetailRows(detail);
  assert.equal(rows[0].catalogProductId,detail.products[0].catalogProductId);
  const similar=rows.find(row=>row.membership?.kind==='suggestion');
  assert.equal(similar?.catalogProductId,null);
  assert.match(similar?.subtitle ?? '',/Similar product/);
  assert.equal(rows.find(row=>row.key.startsWith('place:'))?.membership?.kind,'places');
  detail.products[0]={...detail.products[0],catalogProductId:null,discoveredProductId:'discovered-id',identityKey:'d:discovered-id'};
  const discovered=findDetailRows(detail)[0];
  assert.equal(discovered.openProductId,'discovered-id');
  assert.equal(discovered.catalogProductId,null);
  detail.products[0]={...detail.products[0],identityKey:null,matchKind:'unable_to_identify'};
  const reordered = findDetailRows(detail);
  assert.equal(reordered[0].key, `product:${detail.products[1].id}`);
  assert.equal(reordered[1].key, `product:${detail.products[0].id}`);
  assert.equal(reordered[1].openProductId,null);
});

test('possible matches and styles stay separate from confirmed counts and automatic membership',()=>{
  const detail=findDetailFixture();
  detail.products=[{...detail.products[0],identityKey:null,catalogProductId:null,discoveredProductId:null,matchKind:'possible',saved:false,removed:false}];
  const options=[{sourceProductId:detail.products[0].id,title:'Denim jacket',assessment:{kind:'possible' as const,suggestions:[{key:'style',title:'Blue denim jacket',image:null,score:0.9,kind:'similar_styles' as const}]},reviews:[]}];
  const rows=findDetailRows(detail,options);
  assert.equal(rows[0].matchLabel,'Possible match');assert.equal(rows[0].membership,undefined);assert.equal(rows[0].openProductId,null);
  assert.equal(rows.find(r=>r.candidate)?.matchLabel,'Similar styles');
  assert.match(rows.find(r=>r.candidate)!.subtitle,/not confirmed in this video/);
  assert.deepEqual(findSuggestionCounts(detail,options),{confirmed:0,selected:detail.savedSuggestions.length,possible:1,styles:1});
  assert.equal(findSuggestionCounts(detail,[{...options[0],reviews:[{candidate_key:'style',state:'accepted',product_id:'catalog'}]}]).styles,0);
});

test('unresolved places never request canonical photography even if an inconsistent row carries an ID',()=>{
  const detail=findDetailFixture();detail.places=detail.places.map(p=>({...p,resolution:'unresolved',placeId:'untrusted-stale-id'}));
  assert.ok(findDetailRows(detail).filter(r=>r.key.startsWith('place:')).every(r=>r.placeId===null));
});

test('discovery actions stay separate from confirmed buying and preserve affiliate product paths',()=>{
 const detail=findDetailFixture();const base=detail.products[0];
 const discovery={kind:'official_search' as const,label:'Search ZARA',url:'https://www.zara.com/in/en/search?searchTerm=black+dress',query:'black dress',country:'IN'};
 detail.products=[{...base,identityKey:null,catalogProductId:null,discoveredProductId:null,matchKind:'possible',saved:false,discovery}];
 const row=findDetailRows(detail)[0];assert.equal(row.discovery?.label,'Search ZARA');assert.equal(row.openProductId,null);assert.equal(row.membership,undefined);
 detail.products=[{...base,discovery}];assert.equal(findDetailRows(detail)[0].discovery,null);assert.equal(findDetailRows(detail)[0].openProductId,base.catalogProductId??base.discoveredProductId);
 detail.outcome={...detail.outcome,category:'completed',result:'partial',extractionActive:false,foundProducts:0,foundPlaces:0,savedProducts:0,savedPlaces:0,discoveryProducts:1,stashSync:'complete'};
 assert.equal(findDetailStatus(detail).tone,'success');assert.match(findDetailStatus(detail).message,/exact item could not be confirmed/i);
});

test('partial extraction awaiting automatic saving is processing rather than an attention state',()=>{
 const detail=findDetailFixture();detail.outcome={...detail.outcome,category:'processing',result:'partial',extractionActive:false,stashSync:'pending'};
 assert.equal(findDetailStatus(detail).tone,'working');assert.match(findDetailStatus(detail).message,/Finishing this Find/);
});

test('a private product with merchant links shows its saved state and reserves search for fallback', () => {
  const detail = findDetailFixture();
  detail.products = [{ ...detail.products[0], identityKey: null, catalogProductId: null, privateFinding: true,
    privateSaved: true, saved: false, discovery: { kind: 'google_search', label: 'Search Google',
      url: 'https://www.google.com/search?q=snack', query: 'snack', country: 'IN' },
    listingActions: ['bigbasket.com', 'dawaadost.com'].map(merchant => ({
      merchant, id: merchant, label: 'View listing', qualification: 'Check size at store', country: 'IN',
    })) }];
  const [row] = findDetailRows(detail);
  assert.equal(row.saved, true);
  assert.equal(row.discovery, null);
  assert.equal(row.subtitle, 'Possible match');
  assert.equal(row.listingActions?.length, 2);
  detail.products[0].listingActions = [];
  assert.equal(findDetailRows(detail)[0].discovery?.label, 'Search Google');
});

test('an unsaved grounded place has an immediate search action with its locality',()=>{
 const detail=findDetailFixture();
 detail.places=[{id:'place-id',placeId:null,name:'Cafe & Co',resolution:'unresolved',city:'Pune',locality:null,saved:false,removed:false}];
 const place=findDetailRows(detail).find(row=>row.key==='place:place-id')!;
 assert.equal(place.placeSearch?.label,'Search Maps');
 assert.equal(new URL(place.placeSearch!.url).searchParams.get('query'),'Cafe & Co, Pune');
});
