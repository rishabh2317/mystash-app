import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { afterEach, mock, test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clearLiveProductPreviewMemoForTests } from '../pipeline/productLinkPreview';
import { CatalogService } from '../catalog/CatalogService';
import { InMemoryCatalogRepository } from '../catalog/InMemoryCatalogRepository';
import { MerchantEnrichmentService } from './enrichment/MerchantEnrichmentService';
import { TavilyMerchantExtractor } from './enrichment/TavilyMerchantExtractor';
import { getProductIntelligenceConfig } from './config';
import { ProductResolver, SupabaseDraftUpdater } from './resolver/ProductResolver';
import { TavilyEnrichedPdpSearchStrategy } from './search/TavilyEnrichedPdpSearchStrategy';
import { classifyPdp } from './search/PdpClassifier';
import { pdpSearchHintsAls } from './search/pdpSearchHints';

const originalFetch = global.fetch, originalTavily = process.env.TAVILY_API_KEY, originalOpenAi = process.env.OPENAI_API_KEY;
afterEach(() => { global.fetch = originalFetch; mock.restoreAll(); clearLiveProductPreviewMemoForTests(); if (originalTavily === undefined) delete process.env.TAVILY_API_KEY; else process.env.TAVILY_API_KEY = originalTavily; if (originalOpenAi === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = originalOpenAi; });
const name = 'Lenovo ThinkPad X1 Carbon Gen 12 16GB RAM';
const merchantUrl = 'https://www.amazon.com/Lenovo-ThinkPad-X1-Carbon-Gen-12-16GB-RAM/dp/B000000001';
// Synthetic page fixtures exercise the actual scraper, enrichment and resolver.
// They are not represented as captured HTML from the two reported attempts.
function page(price: boolean) {
  return `<title>${name}</title>${price ? '<meta property="og:image" content="https://cdn.example/laptop.jpg">' : ''}<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name, brand: { name: 'Lenovo' }, model: 'X1 Carbon', sku: '21KC', ...(price ? { offers: { '@type': 'Offer', price: '1299', priceCurrency: 'USD' } } : {}) })}</script>`;
}
function transport(html: string, status = 200) {
  delete process.env.TAVILY_API_KEY;
  mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  global.fetch = async () => new Response(html, { status });
}
function adminDouble(updates: Record<string, unknown>[] = []): SupabaseClient {
  const chain = { select() { return chain; }, eq() { return chain; }, maybeSingle: async () => ({ data: null, error: null }),
    upsert: async () => ({ error: null }), update(patch: Record<string, unknown>) { updates.push(patch); return chain; }, then(resolve: (value: unknown) => void) { resolve({ error: null }); } };
  return { from: () => chain } as unknown as SupabaseClient;
}
function resolver(url = merchantUrl, discoveryTitle = name, additionalUrls:string[] = []) {
  const updates: Record<string, unknown>[] = [], db = adminDouble(updates), catalog = new InMemoryCatalogRepository();
  const search = new TavilyEnrichedPdpSearchStrategy({ name: 'fixture', search: async () => ({ kind: 'Succeeded', provider: 'fixture', candidates: [url,...additionalUrls].map(merchantUrl => ({merchant:new URL(merchantUrl).hostname,merchantUrl,title:discoveryTitle,image:null,score:1})) }) }, new MerchantEnrichmentService(new TavilyMerchantExtractor(db)), 'fixture-import', 'fixture-trace');
  return { catalog, updates, search, resolver: new ProductResolver(new CatalogService(catalog), search, new SupabaseDraftUpdater(db), { write: async () => {} }, { ...getProductIntelligenceConfig(), backgroundResolve: false }, null, 'fixture-import') };
}
const draft = { draftId: 'fixture-draft', externalId: 'fixture-product', name, brand: 'Lenovo', model: 'X1 Carbon', category: 'laptops', confidence: 1 };

for (const price of [false, true]) test(`Creator resolution persists a verified URL with ${price ? 'an available' : 'no'} price`, async () => {
  transport(page(price)); const system = resolver();
  const [result] = await system.resolver.resolveIngest([draft]);
  assert.equal(result.resolutionStatus, 'VERIFIED'); assert.equal(result.merchantUrl, merchantUrl);
  const saved = system.catalog.all()[0]; assert.equal(saved.preferredShoppingUrl, merchantUrl); assert.equal(saved.merchantUrl, merchantUrl);
  assert.equal(saved.price, price ? 'USD 1299' : null);
  assert.ok(system.updates.some(update => update.merchant_url === merchantUrl && update.resolution_status === 'VERIFIED'));
});

test('price-less pages gain PDP admission only with independent merchant evidence, not a lower threshold', async () => {
  transport(page(false));
  const metadata = await new MerchantEnrichmentService(new TavilyMerchantExtractor(adminDouble())).enrich({ merchantUrl, ingestId: 'fixture', traceId: 'fixture' });
  assert.equal(metadata.kind, 'ok'); if (metadata.kind !== 'ok') return;
  const m = metadata.metadata;
  const baseline = classifyPdp({ url: merchantUrl, title: m.title, metadata: { merchantProductMetadata: m.metadataCompleteness >= 35 } });
  const fixed = classifyPdp({ url: merchantUrl, title: m.title, metadata: { ...m.pageEvidence, merchantProductMetadata: m.metadataCompleteness >= 35 } });
  assert.ok(baseline.score < 0.45); assert.equal(baseline.verdict, 'uncertain');
  assert.ok(fixed.score >= 0.45); assert.equal(fixed.verdict, 'pdp'); assert.equal(m.price, null); assert.equal(m.image, null);
});

test('a previously verified price-less catalog destination survives unavailable scraping', async () => {
  transport(page(false)); const system = resolver(); await system.resolver.resolveIngest([draft]);
  global.fetch = async () => { throw Error('scraper unavailable'); };
  const [reused] = await system.resolver.resolveIngest([draft]);
  assert.equal(reused.resolutionStatus, 'VERIFIED'); assert.equal(reused.merchantUrl, merchantUrl);
});

test('Universal Find shares the price-optional merchant resolution without promoting the catalog', async () => {
  transport(page(false)); const system = resolver();
  const [result] = await system.resolver.resolveForUserImport([draft]);
  assert.equal(result.resolutionStatus, 'VERIFIED'); assert.equal(result.discovered?.merchantUrl, merchantUrl); assert.equal(result.discovered?.price, null);
  assert.equal(system.catalog.all().length, 0); assert.equal(system.updates.length, 0);
});

test('official shopping and retailer pages retain price-less structured evidence', async () => {
  transport(page(false));
  for (const url of ['https://www.lenovo.com/product/thinkpad-x1-carbon-gen12', 'https://www.bestbuy.com/product/lenovo-thinkpad-x1-carbon-gen12']) {
    const system = resolver(url); const [result] = await system.resolver.resolveIngest([draft]);
    assert.equal(result.resolutionStatus, 'VERIFIED', url); assert.equal(result.merchantUrl, url);
  }
});

test('failed scraping retains independently confirmed discovery without claiming page verification', async () => {
  transport('unavailable', 503); const system = resolver(); const [result] = await system.resolver.resolveIngest([draft]);
  assert.equal(result.resolutionStatus, 'VERIFIED'); assert.equal(result.merchantUrl, merchantUrl);
  const evidence = system.catalog.all()[0].metadata.merchant_evidence as Array<{ state: string }>;
  assert.equal(evidence[0]?.state, 'DISCOVERY_VERIFIED');
});

test('a price-less page remains useful when the Tavily fallback fails', async () => {
  transport(page(false)); process.env.TAVILY_API_KEY = 'fixture-not-a-real-key';
  const fetchPage = global.fetch; let providerCalls = 0;
  global.fetch = async (url, init) => String(url).includes('api.tavily.com') ? (providerCalls++, new Response('{}', { status: 503 })) : fetchPage(url, init);
  const system = resolver(); const [result] = await system.resolver.resolveIngest([draft]);
  assert.ok(providerCalls <= 3, 'fallback retry budget remains bounded'); assert.equal(result.resolutionStatus, 'VERIFIED'); assert.equal(result.merchantUrl, merchantUrl);
});

test('wrong configurations are rejected even when the merchant page has price and structured Product data', async () => {
  transport(page(true).replaceAll('Gen 12', 'Gen 11')); const system = resolver(); const [result] = await system.resolver.resolveIngest([draft]);
  assert.equal(result.resolutionStatus, 'UNVERIFIED'); assert.equal(result.merchantUrl, null);
});

test('recorded 0.41 Amazon outcomes stay rejected when independent page evidence is unavailable', async () => {
  // Exact persisted observations from Nov 9/10 logs: no price/image/specs, completeness 45;
  // these are deliberately not upgraded into invented Product schema evidence.
  for (const row of [
    { brand: 'Lenovo', name: 'Thinkpad X1 Carbon', model: 'X1 Carbon', context: '2026 Lenovo ThinkPad X1 Carbon #laptop', url: 'https://www.amazon.com/Lenovo-ThinkPad-i7-1365U-Fingerprint-Thunderbolt/dp/B0D8LKZXQX' },
    { brand: 'HP', name: 'Omnibook X', model: 'OmniBook X', context: 'HP OmniBook X - A 14” Snapdragon X Elite Laptop!', url: 'https://www.amazon.com/HP-OmniBook-Snapdragon-X1P-42-100-14-he0099nr/dp/B0F4GTHHCZ' },
  ]) {
    assert.equal(classifyPdp({ url: row.url, title: row.name, metadata: { merchantProductMetadata: true } }).score, 0.41);
    const strategy = new TavilyEnrichedPdpSearchStrategy({ name: 'recorded', search: async () => ({ kind: 'Succeeded', provider: 'recorded', candidates: [{ title: row.name, merchant: 'amazon.com', merchantUrl: row.url, image: null, score: 1 }] }) }, new MerchantEnrichmentService({ name: 'recorded', extract: async () => ({ title: row.name, brand: row.brand, merchantUrl: row.url, price: null, image: null, identitySource: 'merchant_html' }) }), 'recorded', 'recorded');
    const result = await pdpSearchHintsAls.run({ brand: row.brand, name: row.name, model: row.model, category: 'laptops', variantContext: row.context }, () => strategy.search(row.name));
    assert.equal(result.kind, 'Succeeded'); if (result.kind === 'Succeeded') assert.equal(result.candidates.length, 0);
  }
});

for (const evidence of ['product_schema', 'gpt_guess_only', 'different_url'] as const) test(`price-less Tavily recovery requires independent source facts: ${evidence}`, async () => {
  transport('', 503); process.env.TAVILY_API_KEY = 'fixture'; process.env.OPENAI_API_KEY = 'fixture';
  let calls = 0;
  global.fetch = async raw => {
    const url = String(raw); calls++;
    if (url.includes('api.tavily.com')) return Response.json({ results: [{ url: evidence === 'different_url' ? 'https://other.example/product/another' : merchantUrl, raw_content: evidence === 'gpt_guess_only' ? 'No product details available.' : page(false), images: [] }] });
    if (url.includes('api.openai.com')) return Response.json({ choices: [{ message: { content: JSON.stringify({ name, brand: 'Lenovo', price: null, imageUrl: '', currency: null }) } }] });
    return new Response('unavailable', { status: 503 });
  };
  const system = resolver(); const [result] = await system.resolver.resolveIngest([draft]);
  assert.ok(calls <= 3, 'one scrape and the existing Tavily/GPT fallback only');
  assert.equal(result.resolutionStatus, 'VERIFIED');
  assert.equal(result.merchantUrl, merchantUrl);
  const offers = system.catalog.all()[0].metadata.merchant_evidence as Array<{ state: string }>;
  assert.equal(offers[0]?.state, evidence === 'product_schema' ? 'PAGE_VERIFIED' : 'DISCOVERY_VERIFIED', 'GPT guesses never become page verification; the independent discovery fixture still confirms this exact model');
});

for (const item of [
  { brand: 'Google Fitbit', model: 'Air', title: 'Google Fitbit Air', slug: 'google_fitbit_air' },
  { brand: 'Fitbit', model: 'Versa 4', title: 'Fitbit Versa 4', slug: 'fitbit_versa_4' },
  { brand: 'Fitbit', model: 'Versa 4', title: 'OtherBrand Charge 6', slug: 'fitbit_versa_4' },
]) test(`Find image from a late merchant head is identity-checked: ${item.title}`, async () => {
  const url = `https://store.google.com/in/product/${item.slug}`;
  const image = 'https://cdn.example/watch.jpg';
  const expectedName = `${item.brand} ${item.model}`;
  const description = 'Health and fitness tracking with a lightweight wearable.';
  transport(`<html><head><style>${' '.repeat(1_225_000)}</style>
    <meta property="og:title" content="${item.title}">
    <meta property="og:image" content="${image}">
    <meta name="description" content="${description}"></head><body></body></html>`);
  const system = resolver(url, expectedName);
  const [result] = await system.resolver.resolveForUserImport([{
    ...draft, name: expectedName, brand: item.brand, model: item.model, category: 'electronics',
  }]);
  if (item.title === expectedName) {
    assert.equal(result.discovered?.imageUrl, image);
  } else {
    assert.ok(!result.discovered?.imageUrl);
  }
});

test('merchant previews keep the original body limit and a hard cap on an oversized head', async () => {
  transport('');
  for (const [start, size] of [['<head></head><body>', 950_000], ['<head>', 1_850_000]] as const) {
    const html = `<html>${start}${' '.repeat(size)}<meta property="og:image" content="https://cdn.example/late.jpg"></html>`;
    global.fetch = async () => new Response(html);
    const result = await new TavilyMerchantExtractor(adminDouble()).extract({
      merchantUrl: `https://example.com/product/watch-${size}`, ingestId: 'fixture', traceId: 'fixture',
    });
    assert.equal(result?.image, null);
  }
});

test('JBL exact-model Find reads the main Amazon photo and ignores recommendation images', async () => {
  const title = 'JBL Tour Pro 3';
  const photo = 'https://m.media-amazon.com/images/I/fixture-jbl.jpg';
  transport(`<title>${title}</title><script type="application/ld+json">${JSON.stringify({
    '@type':'Product',name:title,brand:'JBL',model:'Tour Pro 3',
  })}</script><img src="https://m.media-amazon.com/images/I/unrelated.jpg">
  <img data-old-hires="${photo}" id="landingImage" src="data:image/gif;base64,x">`);
  const system = resolver('https://www.amazon.in/JBL-Bluetooth-Headphones-Intelligent-Cancelling/dp/B0DDTVL8V2', title);
  const [result] = await system.resolver.resolveForUserImport([{...draft,name:title,brand:'JBL',model:'Tour Pro 3',category:'electronics'}]);
  assert.equal(result.discovered?.imageUrl, photo);
});

const referenceUrl = 'https://www.jbl.com/support/tour-pro-3';
const jblName = 'JBL Tour Pro 3';
const jblPhoto = 'https://www.jbl.com/images/tour-pro-3.jpg';
const earbuds = {...draft,name:jblName,brand:'JBL',model:'Tour Pro 3',category:'electronics'};
function jblPage(model:string, image?:string) {
  return `<script type="application/ld+json">${JSON.stringify({
    '@type':'Product',name:'JBL '+model,model,brand:'JBL',color:'black',description:'Wireless earbuds with a charging case.',
    image,offers:{'@type':'Offer',price:'1',priceCurrency:'USD'},
  })}</script>`;
}
test('a trusted reference can supply an exact photo and details without becoming an offer', async () => {
  transport(jblPage('Tour Pro 3',jblPhoto));
  const [result] = await resolver(referenceUrl,jblName).resolver.resolveForUserImport([earbuds]);
  assert.equal(result.discovered?.imageUrl,jblPhoto);
  assert.equal(result.merchantUrl,null);
  assert.equal(result.discovered?.price,null);
  assert.equal(result.discovered?.currency,null);
  assert.deepEqual(result.discovered?.metadata.shopping_candidates,[]);
  const fields = result.discovered?.metadata.field_provenance as Record<string,{sourceUrl:string}>;
  assert.equal(fields.heroImage.sourceUrl,referenceUrl);
  assert.equal(fields.description.sourceUrl,referenceUrl);
});
test('an exact support photo supplements a separately verified merchant', async () => {
  const store='https://www.amazon.in/JBL-Bluetooth-Headphones-Intelligent-Cancelling/dp/B0DDTVL8V2';
  transport('');
  const reads:string[]=[];
  global.fetch=async input=>{
    const url=String(input); reads.push(url);
    return new Response(url===referenceUrl?jblPage('Tour Pro 3',jblPhoto):jblPage('Tour Pro 3').replace('"price":"1"','"price":"249"'));
  };
  const system=resolver(store,jblName,[referenceUrl]);
  const [result]=await system.resolver.resolveForUserImport([earbuds]);
  assert.equal(result.merchantUrl,store);
  assert.equal(result.discovered?.imageUrl,jblPhoto);
  assert.ok(String(result.discovered?.price).includes('249'));
  assert.equal(reads.filter(url=>url===referenceUrl).length,1);
  assert.ok(reads.length<=3);
});
for (const [label,url,model] of [
  ['wrong generation',referenceUrl,'Tour Pro 2'],
  ['model extension',referenceUrl,'Tour Pro 3 Max'],
  ['lookalike domain','https://www.jbl.com.example.org/support/tour-pro-3','Tour Pro 3'],
]) test('reference rejects '+label, async () => {
  transport(jblPage(model,jblPhoto));
  const [result]=await resolver(url,jblName).resolver.resolveForUserImport([earbuds]);
  assert.ok(!result.discovered?.imageUrl);
});

test('only the matched Product node can identify the reference image and variant', async () => {
  const {matchedReference} = await import('./search/productReference');
  const {readMerchantPageEvidence} = await import('../pipeline/merchantPageEvidence');
  const requested = {brand:'JBL',model:'Tour Pro 3',offerAttributes:[
    {attribute:'colour',value:'black',origin:'observed' as const},
  ]};
  const facts = readMerchantPageEvidence(jblPage('Tour Pro 3',jblPhoto),referenceUrl,true);
  assert.equal(matchedReference(referenceUrl,requested,facts)?.image,jblPhoto);
  assert.equal(matchedReference(referenceUrl,requested,{...facts,attributes:[]}),null);
  assert.equal(matchedReference(referenceUrl,requested,{...facts,attributes:[
    {attribute:'colour',value:'white',origin:'observed'},
  ]}),null);
  assert.equal(matchedReference(referenceUrl,requested,
    readMerchantPageEvidence(jblPage('Tour Pro 3',jblPhoto)+jblPage('Tour Pro 2',jblPhoto),referenceUrl,true)),null);
});

test('a redirect from an approved reference cannot authorize a new publisher',async()=>{
  transport('');
  let calls=0;
  global.fetch=async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://elsewhere.example/product'}});};
  const [result]=await resolver(referenceUrl,jblName).resolver.resolveForUserImport([earbuds]);
  assert.equal(calls,1);
  assert.ok(!result.discovered?.imageUrl);
  assert.equal(result.merchantUrl,null);
});

test('an exhausted product page budget skips a trusted reference without fetching it', async () => {
  const {withFindBudget,withProductBudget,admitProductRequest,PRODUCT_BUDGET} = await import('./budget');
  transport('');
  let reads=0;
  global.fetch=async()=>{reads++;return new Response(jblPage('Tour Pro 3',jblPhoto));};
  await withFindBudget(async()=>{
    await withProductBudget(earbuds.draftId,true,async()=>{
      for(let i=0;i<PRODUCT_BUDGET.pages;i++) assert.ok(admitProductRequest('pages'));
    });
    const [result]=await resolver(referenceUrl,jblName).resolver.resolveForUserImport([earbuds]);
    assert.ok(!result.discovered?.imageUrl);
    assert.equal(reads,0);
  });
});

test('v2 uses the selected Amazon photo for the verified X1 A listing even when X1A metadata scoring misses', async () => {
  const { videoVersion } = await import('../stages/findVideoPolicy');
  const title = 'SE ELECTRONICS X1 A Professional Large-Diaphragm Condenser Microphone for Recording Vocals';
  const photo = 'https://m.media-amazon.com/images/I/fixture-x1a.jpg';
  transport(
    '<title>' +
      title +
      '</title><img src="https://m.media-amazon.com/images/I/other.jpg"><img id="landingImage" data-old-hires="' +
      photo +
      '">',
  );
  const system = resolver('https://www.amazon.in/SE-Electronics-X1-A/dp/B000000002', title);
  const [result] = await videoVersion.run('v2', () =>
    system.resolver.resolveForUserImport([
      {
        ...draft,
        name: 'SE Electronics X1A',
        brand: 'SE Electronics',
        model: 'X1 A',
        category: 'Other',
        requireMerchantPage: true,
        evidence: { videoIdentityEvidence: 'gemini_visual', visualMerchantPolicy: 2 },
      },
    ]),
  );
  assert.equal(result.discovered?.imageUrl, photo);
  assert.ok(result.discovered?.metadata.find_product_facts);
  assert.equal((result.discovered?.metadata.field_provenance as any)?.heroImage?.provider, 'www.amazon.in');
});
