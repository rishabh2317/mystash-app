import {geminiErrorReason} from './geminiAccess';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { downloadOrRecover, findVideoRecovery, findings, visualRows } from './geminiFindVideo';
import { importWorkContext } from '../../user-import/workContext';
import { withOperation, type MeterStore } from '../../finops/meter';
import { runProgressiveExtract } from '../../stages/progressiveExtract';
import { YoutubeDownloadFailed } from './VideoProvider';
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
    assert.deepEqual(calls,['start','dispatch','gemini','finish','download']);
  }
  const step = async (s:string) => ({action:s==='start'?'download':'ok'});
  assert.deepEqual(await downloadOrRecover(async()=>local,step,async()=>assert.fail('restricted'),both,false),{downloaded:local});
  const controller = new AbortController();
  await importWorkContext.run({sourceId:'s',attemptId:'a',signal:controller.signal},async()=>{
    await assert.rejects(downloadOrRecover(async()=>assert.fail('cancelled'),step,async()=>{ controller.abort(); return rows; },both),/abort/i);
  });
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
