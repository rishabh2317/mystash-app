import {toUserProductDraft} from '../../content-source/processing/ContentSourceResolutionService';
import type {ContentSourceProductRecord} from '../../content-source/domain/types';
import receipts from './fixtures/geminiFindReceipts.json';
import { decidePlaceMention } from '../../place/decidePlaceMention';
import { ProductNormalizer } from '../../product-intelligence/normalizer/ProductNormalizer';
import { buildProductSearchQuery } from '../../product-intelligence/search/ProductSearchQueryBuilder';
import {geminiErrorReason} from './geminiAccess';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '../../logger';
import { analyzeFindVideo, downloadOrRecover, findVideoRecovery, findings, visualRows } from './geminiFindVideo';
import { importWorkContext } from '../../user-import/workContext';
import { withOperation, type MeterStore } from '../../finops/meter';
import { runProgressiveExtract } from '../../stages/progressiveExtract';
import { YoutubeRateLimited } from './youtubeCooldown';
import { YoutubeEvidenceExhausted, YoutubeDownloadFailed } from './VideoProvider';
import { decideFindOffers } from '../../product-observation/merchantActions';
import type { ResolveDraftResult } from '../../product-intelligence/domain/types';

const both = { products: true, places: true };
const sample = {
  kind: 'product', item: 'black wireless earbuds', visibleEvidence: 'rounded black case', seconds: 7.5,
  inscription: 'SONY WF-C710NSA', inscriptionLocation: 'front of the box', brand: 'Sony', model: 'WF-C710NSA'
};

it('logs the provider reason without including submitted inputs or credentials',()=>{
  assert.equal(geminiErrorReason({error:{status:'INVALID_ARGUMENT',message:'sensitive input',
    details:[{reason:'API_KEY_INVALID'}]}}),'INVALID_ARGUMENT API_KEY_INVALID');
  assert.equal(geminiErrorReason({error:{message:'User location is not supported for the API use.'}}),'UNSUPPORTED_LOCATION');
  assert.equal(geminiErrorReason({error:{message:'do not log this'}}),'UNKNOWN');
});

it('records only the Find ID, HTTP status and sanitized reason when the clip request is denied', async t => {
  const warn = t.mock.method(logger, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { status: 'PERMISSION_DENIED', message: 'private provider message and clip URL',
      details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }] },
  }, {status:403}));
  await withOperation({ id:'find-fixture', kind:'find', action:'extract' }, async () => {
    await assert.rejects(analyzeFindVideo('abcdefghijk', both, 'fixture-key', 'private context'), /HTTP 403/);
  }, 0, {admit:async()=>{}, start:async()=>{}, finish:async()=>{}});
  assert.deepEqual(warn.mock.calls.map(call => call.arguments), [[
    { findId:'find-fixture', httpStatus:403, reason:'PERMISSION_DENIED API_KEY_SERVICE_BLOCKED' },
    'find.gemini_clip.http_error',
  ]]);
});

it('requires a localized inscription, rejects a model suffix mismatch, and keeps separate observations', () => {
  const input = [sample, { ...sample, model: 'WF-C710N' }, { ...sample, brand: 'Noise', model: 'Buds', inscription: 'N' },
    { ...sample, kind: 'place', item: 'Cafe', inscription: 'Cafe' }, { ...sample, kind: 'place', item: 'Other Cafe' },
    { ...sample, seconds: -3 }, { ...sample, item: 'https://unsafe.example' }];
  const rows = visualRows(input, both);
  assert.deepEqual(rows.map(r => [r.kind, r.brand, r.model]), [
    ['product', 'Sony', 'WF-C710NSA'], ['product', 'Sony', ''], ['product', '', ''], ['place', '', '']]);
  const product = findings(rows).products[0]!;
  assert.ok(typeof product.evidence === 'object' && !product.evidence.frameCount && product.evidence.identification?.kind === 'possible');
  assert.equal(visualRows(input, { products: false, places: true }).length, 1);
  assert.throws(() => visualRows({}, both));
  assert.throws(() => visualRows([{ ...sample, seconds: 61 }], both));
  assert.deepEqual(visualRows([], both), []);
});

it('keeps a signless landmark as a visual hypothesis and rejects a caption alone',()=>{
  const taj={kind:'place',item:'Taj Mahal',seconds:10,visibleEvidence:'White marble dome flanked by minarets',
    landmarkFeatures:['large white onion dome','four freestanding minarets']};
  const rows=visualRows([taj],both);
  assert.deepEqual(visualRows(rows,both),rows);
  assert.equal(findings(rows).places[0].category,'landmark');
  assert.deepEqual(findings(visualRows([{...taj,item:'volcano summit',landmarkFeatures:['rocky slope','sea of clouds']}],both)).places,[]);
  assert.throws(()=>visualRows([{...taj,landmarkFeatures:[]}],both));
  assert.throws(()=>visualRows([{...taj,landmarkFeatures:['white dome','WHITE DOME']}],both));
});

it('requires a read merchant page with the same brand and full model for a visual offer', () => {
  const url = 'https://www.sony.co.in/products/wf-c710nsa';
  const page = { title: 'Sony WF-C710NSA wireless earbuds', brand: 'Sony', model: 'WF-C710NSA' };
  const result: ResolveDraftResult = {
    draftId: 'p', resolutionStatus: 'UNRESOLVED', catalogProductId: null, merchantUrl: null, affiliateUrl: null,
    aiConfidence: .7, matchConfidence: null, decision: 'unresolved', reason: 'fixture', enqueueBackground: false, merchantEvidence: [
      { url, pageRead: 'READ', page }, { url: url + '-foreign', pageRead: 'READ', page: { ...page, brand: 'Other' } },
      { url: url + '-variant', pageRead: 'READ', page: { ...page, model: 'WF-C710N' } },
      { url: url + '-index', pageRead: 'NOT_ATTEMPTED', discovery: { title: page.title, provider: 'index' } }]
  };
  const qualify = (model: string | null) => decideFindOffers('p', 'IN', { name: 'wireless earbuds', brand: 'Sony', model },
    result, null, 'gemini_visual').actions.map(a => a.url);
  assert.deepEqual(qualify(page.model), [url]); assert.deepEqual(qualify(null), []);
});

it('uses local video only for ineligible remote input, provider failure or unusable scoped evidence', async () => {
  const local = { localPath: 'fixture', durationMs: 123 };
  const rows = visualRows([sample], both);
  const generic = visualRows([{kind:'place',item:'volcano summit',seconds:1,visibleEvidence:'rocky slope',
    landmarkFeatures:['rocky slope','sea of clouds']}], both);
  for (const analyze of [async () => [], async () => generic, async () => { throw Error('HTTP 503'); }]) {
    const calls: string[] = [];
    const run = await downloadOrRecover(async () => { calls.push('download'); return local; },
      async s => { calls.push(s); return {action:s==='start'?'download':'ok'}; },
      async () => { calls.push('gemini'); return analyze(); },both);
    assert.deepEqual(run,{downloaded:local});
    assert.deepEqual(calls,['start','dispatch','gemini','download','finish']);
  }
  const step = async (s:string) => ({action:s==='start'?'download':'ok'});
  assert.deepEqual(await downloadOrRecover(async()=>local,step,async()=>assert.fail('restricted'),both,false),{downloaded:local});
  const controller = new AbortController();
  await importWorkContext.run({sourceId:'s',attemptId:'a',signal:controller.signal},async()=>{
    await assert.rejects(downloadOrRecover(async()=>assert.fail('cancelled'),step,async()=>{ controller.abort(); return rows; },both),/abort/i);
  });
});

it('finishes a Places-only inspection with no identifiable venue and preserves a provider failure', async () => {
  const scope = { products:false, places:true };
  const unnamed = visualRows([{kind:'place', item:'theme park', seconds:2, placeName:'',
    visibleEvidence:'Backyard styled as a Greek alley', landmarkFeatures:['white walls','blue shutters']}], scope);
  const step = async (action:string) => ({action:action === 'start' ? 'download' : 'ok'});
  for (const rows of [[], unnamed]) {
    const result = await downloadOrRecover(async()=>assert.fail('unnecessary download'), step, async()=>rows, scope);
    assert.deepEqual(result, {visual:{products:[],places:[]}});
  }
  const replay = await downloadOrRecover(async()=>assert.fail('replay download'),
    async()=>({action:'replay',observations:unnamed}),async()=>assert.fail('remote replay'),scope);
  assert.deepEqual(replay, {visual:{products:[],places:[]}});
  let downloads = 0;
  await assert.rejects(downloadOrRecover(async()=>{ downloads++; throw new YoutubeRateLimited(Date.now()+300000); },
    step,async()=>{throw Error('HTTP 403');},scope), YoutubeEvidenceExhausted);
  assert.equal(downloads,1);
  await assert.rejects(downloadOrRecover(async()=>assert.fail('duplicate download'),
    async()=>({action:'replay',observations:[]}),async()=>assert.fail('remote replay'), scope), YoutubeEvidenceExhausted);
});

it('recovers a local lookup blocked before dispatch without repeating the remote analysis', async () => {
  for (const allowRemote of [true, false]) {
    let phase = '', remoteCalls = 0, upstreamRequests = 0;
    const step = async (action: string) => {
      if (action === 'start') {
        if (phase) return {action:'replay', observations:null};
        phase='downloading';
        return {action:'download'};
      }
      phase = action === 'downloaded' ? '' : action;
      return {action:'ok'};
    };
    const analyze = async () => { remoteCalls++; throw Error('HTTP 403'); };
    const limit = new YoutubeRateLimited(Date.now()+300000, true);
    await assert.rejects(downloadOrRecover(async()=>{throw limit;}, step, analyze, both, allowRemote), e=>e===limit);
    const local = {localPath:'fixture',durationMs:1000};
    assert.deepEqual(await downloadOrRecover(async()=>{upstreamRequests++;return local;},step,analyze,both,allowRemote), {downloaded:local});
    assert.equal(remoteCalls,allowRemote ? 1 : 0);
    assert.equal(upstreamRequests,1);
  }
});

it('replays a metered JSON result across worker retries through the progressive extractor', async (t) => {
  const keys = ['GEMINI_API_KEY', 'FINOPS_METERING_ENABLED', 'FIND_GEMINI_YOUTUBE_FALLBACK'] as const;
  const env = keys.map(k => process.env[k]);
  t.after(() => keys.forEach((k, i) => { if (env[i] === undefined) delete process.env[k]; else process.env[k] = env[i]; }));
  Object.assign(process.env, { GEMINI_API_KEY: 'fixture', FINOPS_METERING_ENABLED: 'true', FIND_GEMINI_YOUTUBE_FALLBACK: 'true' });
  let localSuccess = false, framePasses = 0;
  let downloads = 0, requests = 0, phase = '', observations: unknown = null;
  let finishReason = 'STOP', responseText = JSON.stringify([sample]);
  const attempts: Record<string, unknown>[] = [];
  const store: MeterStore = { admit: async () => { }, start: async e => { attempts.push(e); }, finish: async (id, e) => { Object.assign(attempts.find(a => a.id === id)!, e); } };
  const admin = {
    async rpc(_: string, p: Record<string, unknown>) {
      assert.equal(p.p_import, 'find'); assert.equal(p.p_attempt, 'lease');
      if (p.p_step === 'start' && phase) return { data: { action: 'replay', observations } };
      phase = String(p.p_step); observations = p.p_observations;
      return { data: { action: phase === 'start' ? 'download' : 'ok' } };
    }
  } as unknown as SupabaseClient;
  t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init: RequestInit) => {
    requests++;
    const body = JSON.parse(String(init.body));
    assert.equal(body.contents[0].parts[0].fileData.fileUri, 'https://www.youtube.com/watch?v=abcdefghijk');
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    assert.equal(new Headers(init.headers).has('x-mystash-import-source'), false);
    return Response.json({
      candidates: [{ finishReason, content: { parts: [{ text: responseText }] } }],
      usageMetadata: { promptTokenCount: 99, promptTokensDetails: [{ modality: 'VIDEO', tokenCount: 99 }], candidatesTokenCount: 15 }
    });
  });
  const run = () => runProgressiveExtract({
    admin, sourceUrl: 'fixture', platform: 'youtube', externalVideoId: 'abcdefghijk',
    correlationId: 'source', traceId: 'trace', cacheScope: 'user-import'
  }, {
    context: async () => ({ title: '', description: '', creator: '', descriptionSource: 'none', thumbnailUrl: null, transcript: '' }),
    readCache: async () => null, writeCache: async () => { assert.ok(localSuccess, 'partial clip must not populate shared extraction cache'); return 'fixture'; },
    reasoner: { name: 'fixture', reason: async () => ({ products: [], places: [], meta: { provider: 'fixture', durationMs: 0 } }) },
    workDir: async () => '/fixture', video: {
      name: 'fixture', download: async (_url, _dir, opts) => {
        assert.ok(opts?.singleAttempt); downloads++;
        if (localSuccess) return {localPath:'/fixture/movie',durationMs:1000};
        throw new YoutubeDownloadFailed('HTTP 403');
      }
    },
    adaptiveFrames: async () => {
      assert.ok(localSuccess); framePasses++;
      return {durationMs:1000,frames:[{index:0,timestampMs:0,storagePath:'fixture'}]};
    },
    upload: async (_,batch) => ({...batch,objectPaths:[],sha256s:[]}), moreFrames: async () => [],
    media: {name:'local frames',analyze:async ({frames})=>({frames,objects:[],ocr:[],logos:[],activities:[],
      scene:{label:'room',confidence:.8},providerMeta:{vision:'local',ocr:'local',logo:'local',scene:'local'}})}
  });
  await withOperation({ id: 'find', kind: 'find', action: 'extract' }, () => importWorkContext.run(
    { sourceId: 'source', attemptId: 'lease', signal: new AbortController().signal }, async () => {
      for (let i = 0; i < 2; i++) {
        const r = await run();
        assert.ok(r.kind === 'ok' && r.finalStage === 'gemini_youtube' && r.products[0]?.model === 'WF-C710NSA');
      }
      assert.equal(downloads,0); assert.equal(requests,1); assert.equal(framePasses,0);
      phase = 'dispatch'; observations = null;
      const lost = await run(); assert.ok(lost.kind === 'ok' && lost.productsIncomplete);
      for (const [finish, text] of [['MAX_TOKENS', JSON.stringify([sample])], ['STOP', 'invalid JSON']]) {
        phase = ''; finishReason = finish; responseText = text;
        const invalid = await run();
        assert.ok(invalid.kind === 'ok' && invalid.productsIncomplete && !invalid.products.length);
        await run(); // ambiguous or unusable provider response must not dispatch again
      }
      phase=''; finishReason='STOP'; responseText='[]'; localSuccess=true;
      const fromFrames=await run(); assert.ok(fromFrames.kind==='ok' && fromFrames.finalStage==='stage2');
      assert.equal(framePasses,1);
      assert.equal(findVideoRecovery(admin, 'wrong-source', 'abcdefghijk', both), undefined);
    }), 0, store);
  assert.equal(downloads, 4); assert.equal(requests, 4);
  const remote = attempts.filter(e => e.provider === 'gemini');
  assert.equal(remote.length, 4); assert.equal(remote[0].operation_id, 'find');
  assert.deepEqual(remote[0].units, { direct_video_input_video: 99, output: 15 });
});

it('maps signed venues and signless landmarks to the Places query', async () => {
  const cafe = receipts.cafe;
  const gateway = receipts.gateway;
  const map = (row: typeof cafe) => findings(visualRows([row], both)).places[0];
  const queries: string[] = [];
  const search = async (query: string) => {
    queries.push(query);
    return { ok: true as const, candidates: [] };
  };
  assert.equal((await decidePlaceMention(map(cafe), search)).outcome, 'unresolved');
  const neighbor = {...cafe, inscriptionLocation: 'sign outside the neighboring shop'};
  assert.equal((await decidePlaceMention(map(neighbor), search)).outcome, 'discarded');
  assert.equal((await decidePlaceMention(map(gateway), search)).outcome, 'unresolved');
  await decidePlaceMention(map(receipts.lords), search);
  assert.deepEqual(queries, ["Altaf's Cafe Kodaikanal", 'Gateway of India Mumbai', "Lord's Cricket Ground"]);

});

it('replays garment receipts through discovery and merchant query builders', () => {
  const rows = receipts.rows;
  const {products} = findings(visualRows(rows, both));
  assert.equal(products.length, rows.length);
  for (const [index, candidate] of products.entries()) {
    const row = rows[index];
    const draft = {...candidate, evidence: candidate.evidence as Record<string,unknown>, draftId:'fixture', externalId:'receipt', confidence:0.65};
    const norm = new ProductNormalizer().normalize(draft);
    for (const options of [{identityFirst:true},{merchantOnly:true}]) {
      const {query} = buildProductSearchQuery(draft,norm,options);
      for (const other of rows.filter(r => r !== row && !r.model)) assert.ok(!query.includes(other.inscription));
      if (row.model) assert.match(query,/cinch baggy/i);
      else assert.ok(query.includes(row.inscription), query);
    }
  }
});

it('omits ambiguous overlay codes and codes missing from a receipt', () => {
  const [, blouse, skirt] = receipts.rows;
  for (const rows of [
    [blouse, {...skirt, seconds: blouse.seconds}],
    [blouse, {...skirt, inscription: blouse.inscription}],
    [{...blouse, inscription: ''}],
  ]) {
    const {products} = findings(visualRows(rows, both));
    for (const candidate of products) {
      assert.ok(typeof candidate.evidence === 'object');
      assert.equal(candidate.evidence.discoveryStyleCode, undefined);
      assert.equal(candidate.model, null);
    }
  }
});

it('uses the depicted identity only and keeps a style code scoped to the item inscription',()=>{
  const row={...receipts.lords,placeName:'Example Arena',locality:'Mumbai',
    visibleEvidence:'Depicted venue: Example Arena. Distinctive pavilion and tower in Mumbai.'};
  const place=(r: typeof row)=>findings(visualRows([r],both)).places[0];
  assert.equal(place(row).name,'Example Arena');
  assert.equal(place(row).locality,'Mumbai');
  assert.equal(place({...row,visibleEvidence:'A sponsor banner for Example Arena appears nearby.'}),undefined);
  const signed={...receipts.cafe,item:'coffee house',placeName:"Altaf's Cafe",landmarkFeatures:[],
    visibleEvidence:"Depicted venue: Altaf's Cafe. Painted lettering over the entrance."};
  assert.equal(findings(visualRows([signed],both)).places[0].name,"Altaf's Cafe");
  const overlay={...signed,inscriptionLocation:'venue name overlay'};
  assert.equal(findings(visualRows([overlay],both)).places[0]?.name,"Altaf's Cafe");
  assert.throws(()=>visualRows([{...overlay,visibleEvidence:'Sponsor in the background'}],both));
  const comma={...overlay,locality:'Amsterdam',visibleEvidence:"Depicted venue: Altaf's Cafe, shown with an awning in Amsterdam"};
  assert.equal(findings(visualRows([comma],both)).places[0]?.locality,'Amsterdam');
  assert.throws(()=>visualRows([{...comma,visibleEvidence:"Depicted venue: Altaf's Cafe Plus, shown in Amsterdam"}],both));
  const sponsor=findings(visualRows([{...sample,inscriptionLocation:'background sponsor banner'}],both)).products[0];
  assert.equal(sponsor.brand,null);assert.equal(sponsor.model,null);
  const product={...receipts.rows[1],styleCode:'7521/263/700',inscription:'STYLE 7521/263/700'};
  for(const [r,expected] of [[product,product.styleCode],[{...product,inscription:'other marking'},undefined]] as const){
    const e=findings(visualRows([r],both)).products[0].evidence;
    assert.equal(typeof e==='object' && e.discoveryStyleCode,expected);
  }
});

it('keeps compact markings and spoken identities scoped to discovery, never verification',()=>{
  const item={kind:'product',item:'camera',visibleEvidence:'A camera in hand',seconds:2,
    inscription:'AX90124',inscriptionLocation:'case back',spokenName:'Studio Zoom'};
  const second={...item,seconds:10,inscription:'BY21630',spokenName:'Orbit Mini'};
  const products=findings(visualRows([item,second],both)).products;
  assert.equal(products.length,2);
  for(const [i,p] of products.entries()){
    assert.equal(p.model,null);
    assert.equal(p.brand,null);
    const draft={...p,evidence:p.evidence as Record<string,unknown>,draftId:'fixture',externalId:'source'};
    const norm=new ProductNormalizer().normalize(draft);
    for(const options of [{identityFirst:true},{merchantOnly:true}]){
      const {query}=buildProductSearchQuery(draft,norm,options);
      assert.ok(query.includes(i?second.inscription:item.inscription),query);
      assert.match(query,i?/orbit mini/i:/studio zoom/i);
      assert.doesNotMatch(query,i?/studio|AX90124/i:/orbit|BY21630/i);
    }
  }
  for(const change of [{inscriptionLocation:'background'},{inscriptionLocation:'serial number on back'},
      {inscription:'12345678'},{inscription:'2024-03-12'}]){
    const [p]=findings(visualRows([{...item,...change,spokenName:'https://example.com'}],both)).products;
    assert.ok(typeof p.evidence==='object' && !p.evidence.discoveryStyleCode && !p.evidence.discoverySpokenName);
  }
});

it('requires an independent item code for a spoken lookup pair and preserves merchant confirmation',()=>{
  const row={kind:'product',item:'camera',visibleEvidence:'Compact camera',seconds:4,inscriptionLocation:'product label',
    inscription:'BX12160',spokenBrand:'Studio',spokenModel:'BX12160',spokenName:'Studio BX12160'};
  for(const r of [row,{...row,inscription:''},{...row,inscription:'BX12161'},{...row,spokenName:'Other BX12160'}]){
    const [p]=findings(visualRows([r],both)).products;
    assert.ok(typeof p.evidence==='object');
    assert.equal(p.evidence.identification?.kind,'possible');
    assert.equal(p.brand,null);
    assert.equal(p.model,null);
    const draft=toUserProductDraft({...p,id:'fixture'} as unknown as ContentSourceProductRecord);
    assert.equal(draft.requireMerchantPage,true);
    assert.equal(draft.brand,r===row?'Studio':null);
    assert.equal(draft.model,r===row?'BX12160':null);
    assert.deepEqual(p.evidence.corroboratedVideoIdentity,r===row?{brand:'Studio',model:'BX12160'}:undefined);
  }
});

it('requires exact page brand and model when the dial confirms the brand and narration supplies the reference', async()=>{
  const {pageConfirmsVisualIdentity}=await import('../../product-intelligence/verification/merchantEvidence');
  const base={kind:'product',item:'camera',visibleEvidence:'Camera with logo',seconds:4,inscriptionLocation:'body',
    brand:'Studio',inscription:'Studio',spokenBrand:'Studio',spokenModel:'BX12160',spokenName:'Studio BX12160'};
  for(const row of [base,{...base,brand:'Other',inscription:'Other'},{...base,inscription:'Studio BX12161',model:'BX12161'}]){
    const [p]=findings(visualRows([row],both)).products;
    const draft=toUserProductDraft({...p,id:'fixture'} as unknown as ContentSourceProductRecord);
    const merchant={url:'https://example.org/product',pageRead:'READ' as const,page:{brand:'Studio',model:'BX12160',title:'Studio Camera'}};
    assert.equal(pageConfirmsVisualIdentity(draft,merchant),row===base);
    assert.equal(pageConfirmsVisualIdentity(draft,{...merchant,page:{...merchant.page,model:null}}),false);
    assert.equal(pageConfirmsVisualIdentity(draft,{...merchant,pageRead:'UNAVAILABLE'}),false);
    assert.equal(draft.requireMerchantPage,true);
  }
});

it('uses the pinned cache price without double charging multimodal inputs',async()=>{
 const {videoUsage}=await import('./directVideoUsage');
 const measure=(cachedContentTokenCount:number)=>videoUsage({usageMetadata:{
   promptTokensDetails:[{modality:'TEXT',tokenCount:576},{modality:'VIDEO',tokenCount:6761}],
   promptTokenCount:7337,candidatesTokenCount:568,cachedContentTokenCount,
 }},200);
 const hit=measure(5672);
 assert.equal(hit.complete,true);
 assert.deepEqual(hit.units,{input:1665,cached:5672,output:568});
 assert.equal(hit.counters?.direct_video_input_video,6761);
 assert.equal(measure(7338).complete,false);
});
