import type { MediaUnderstandingInput, MediaUnderstandingProvider } from './MediaUnderstandingProvider';
import type { MediaUnderstandingResult, FrameRef } from '../domain/types';
import { type Observation, measured, meteringEnabled, currentOperation, localEvent } from '../finops/meter';
import { assertImportWorkActive, importProviderFetch } from '../user-import/workContext';
import { regionalVideoRequest } from '../providers/video/geminiAccess';
import { findVideoModel, modelEndpoint } from '../providers/video/geminiRequest';
import { buildVisualRequest, validVisualImages } from './geminiVisualRequest';

function list(v: unknown, max: number): unknown[] {
  if (!Array.isArray(v) || v.length > max) throw Error('Invalid visual list');
  return v;
}
function record(v: unknown): Record<string,unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('Invalid visual row');
  return v as Record<string,unknown>;
}
function literal(v: unknown): string {
  if (typeof v !== 'string' || !v.trim() || v.length > 300 || /[\u0000-\u001f]/.test(v)) throw Error('Invalid visual text');
  return v.trim();
}
function score(v:unknown) {
  if (typeof v!=='number' || !Number.isFinite(v) || v<0 || v>1) throw Error('Invalid visual confidence');
  return v;
}
function texts(v: unknown) { return list(v,48).map(literal); }
export function parseVisualFacts(raw:unknown, frames:FrameRef[]): MediaUnderstandingResult {
  const payload = record(raw);
  if (payload.coverage !== 'complete') throw Error('Incomplete visual coverage');
  const scene=record(payload.scene);
  const result: MediaUnderstandingResult = {
    objects:[],ocr:[],logos:[],scene:{label:literal(scene.label),environment:typeof scene.environment==='string' ? scene.environment.slice(0,300) : undefined,confidence:score(scene.confidence)},
    activities:list(payload.activities,48).map(v=>{const activity=record(v);return {label:literal(activity.label),confidence:score(activity.confidence)};}),
    frames:frames.map(({index,timestampMs,storagePath})=>({index,timestampMs,storagePath})),
    providerMeta:{vision:'gemini',ocr:'gemini',logo:'gemini',scene:'gemini'},
  };
  const remaining = new Map(frames.map(f=>[f.index,f]));
  for (const entry of list(payload.frames,frames.length)) {
    const row = record(entry);
    const frame = remaining.get(row.index as number);
    if (!frame) throw Error('Unknown or duplicate visual frame');
    remaining.delete(frame.index);
    const at = {frameIndex:frame.index,timestampMs:frame.timestampMs,confidence:0.65};
    const addText = (lines:string[],objectId?:string) => {
      for (const text of lines) result.ocr.push({...at,text,objectId});
    };
    const addLogos = (logos:string[],objectId?:string) => {
      for (const description of logos) result.logos.push({...at,description,objectId});
    };
    addText(texts(row.text)); addLogos(texts(row.logos));
    for (const [index,entry] of list(row.objects,32).entries()) {
      const item = record(entry), objectId = 'f'+frame.index+'-o'+index;
      const box = list(item.box,4);
      if (box.length!==4 || !box.every(n=>typeof n==='number' && Number.isInteger(n) && n>=0 && n<=1000)) throw Error('Invalid visual box');
      const [top,left,bottom,right] = box as number[];
      if (top>=bottom || left>=right) throw Error('Empty visual box');
      const lines=texts(item.text), attributes:Record<string,string> = Object.create(null);
      for (const entry of list(item.attributes,24)) {
        const attr=record(entry), key=literal(attr.key), value=literal(attr.value);
        if (!/^[a-z][a-zA-Z0-9_]{0,47}$/.test(key) || ['constructor','prototype'].includes(key)) continue;
        if (['brandText','visibleIdentifier','venueName','branch','locality','city'].includes(key) &&
            !lines.some(line=>(' '+line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ').includes(' '+value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' '))) continue;
        attributes[key]=value;
      }
      if (typeof item.identifierRecovery!=='boolean') throw Error('Missing identifier recovery decision');
      result.objects.push({...at,confidence:score(item.confidence),identifierRecovery:item.identifierRecovery,objectId,label:literal(item.label),attributes,bbox:{x:left/1000,y:top/1000,w:(right-left)/1000,h:(bottom-top)/1000}});
      addText(lines,objectId); addLogos(texts(item.logos),objectId);
    }
  }
  if (remaining.size) throw Error('Missing visual frame');
  return result;
}

async function analyze(input:MediaUnderstandingInput) {
  const images=input.frames.map(f=>({index:f.index,jpeg:f.base64Jpeg}));
  if (!validVisualImages(images)) throw Error('Ineligible visual batch');
  const regional=regionalVideoRequest({visualImages:images});
  const key=process.env.GEMINI_API_KEY;
  if (!regional && !key) throw Error('Missing visual credential');
  const request = regional ?? {url:modelEndpoint+':generateContent',options:{
    method:'POST',redirect:'error' as const,headers:{'content-type':'application/json','x-goog-api-key':key!},
    signal:AbortSignal.timeout(30000),body:JSON.stringify(buildVisualRequest(images)),
  }};
  const {status,body}=await measured('gemini','find_visual_frames',async()=>{
    const response=await importProviderFetch(request.url,request.options);
    return {status:response.status,body:await response.json().catch(()=>null)};
  },({status,body}):Observation=>{
    const u=body?.usageMetadata, input=u?.promptTokenCount, cached=u?.cachedContentTokenCount??0;
    const out=u?.candidatesTokenCount, thinking=u?.thoughtsTokenCount??0;
    const ok=(v:unknown)=>Number.isSafeInteger(v) && Number(v)>=0;
    const known=ok(input)&&ok(cached)&&cached<=input&&ok(out)&&ok(thinking);
    return {status, model:body?.modelVersion,complete:status===200 && known,
      counters:{image_count:images.length}, units:known?{input:input-cached,cached,output:out+thinking}:{}};
  },0,findVideoModel);
  const candidate=body?.candidates?.[0];
  if (body?.promptFeedback?.blockReason || ['SAFETY','PROHIBITED_CONTENT','BLOCKLIST','SPII'].includes(candidate?.finishReason)) throw new BlockedVisual();
  if (status!==200 || candidate?.finishReason!=='STOP') throw Error('Unavailable visual facts');
  const text=candidate.content?.parts?.filter((part:{thought?:boolean})=>!part.thought).map((part:{text?:string})=>part.text).join('');
  return parseVisualFacts(JSON.parse(text),input.frames);
}
class BlockedVisual extends Error {}
export class GeminiFirstVisual implements MediaUnderstandingProvider {
  readonly name='gemini-first-visual';
  constructor(private fallback:MediaUnderstandingProvider & {
    recoverIdentifiers?(input:MediaUnderstandingInput,facts:MediaUnderstandingResult):Promise<void>
  }, private primary=analyze) {}
  async analyze(input:MediaUnderstandingInput) {
    const op=currentOperation();
    const benchmark=op?.kind==='background' && op.action==='paired_find_visual_benchmark' && process.env.FIND_VISUAL_BENCHMARK==='true';
    if (process.env.FIND_GEMINI_VISUAL_FIRST!=='true' || !meteringEnabled() || (op?.kind!=='find' && !benchmark)) return this.fallback.analyze(input);
    assertImportWorkActive();
    let facts:MediaUnderstandingResult;
    try { facts=await this.primary(input); }
    catch (err) {
      assertImportWorkActive();
      if (err instanceof BlockedVisual || (err instanceof Error && err.message.startsWith('FinOps'))) throw err;
      await localEvent('gemini_visual_fallback',{batches:1});
      return this.fallback.analyze(input);
    }
    assertImportWorkActive();
    await this.fallback.recoverIdentifiers?.(input,facts);
    // A schema-complete response can omit the entire inventory of a cutaway.
    // Check those frames as one bounded batch; already-covered frames keep their evidence.
    const populated = new Set(facts.objects.map(object => object.frameIndex));
    const missing = input.frames.filter(frame => !populated.has(frame.index));
    if (populated.size && missing.length) {
      assertImportWorkActive();
      await localEvent('gemini_visual_empty_frame_recovery',{frames:missing.length,batches:1});
      const rescued = await this.fallback.analyze({...input,frames:missing});
      facts.objects.push(...rescued.objects);
      const known = new Set(facts.ocr.map(line=>JSON.stringify([line.frameIndex,line.objectId,line.text])));
      for (const line of rescued.ocr) {
        const key = JSON.stringify([line.frameIndex,line.objectId,line.text]);
        if (!known.has(key)) { facts.ocr.push(line); known.add(key); }
      }
      const logos = new Set(facts.logos.map(logo=>JSON.stringify([logo.frameIndex,logo.description])));
      for (const logo of rescued.logos) {
        const key=JSON.stringify([logo.frameIndex,logo.description]);
        if (!logos.has(key)) { facts.logos.push(logo); logos.add(key); }
      }
      (facts.providerMeta.calls??=[]).push(...(rescued.providerMeta.calls??[]));
      facts.providerMeta.failed=rescued.providerMeta.failed;
    }
    return facts;
  }
}
