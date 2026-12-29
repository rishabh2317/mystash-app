import { addResource } from '../finops/meter';
import type { MediaUnderstandingProvider, MediaUnderstandingInput } from './MediaUnderstandingProvider';
import type { MediaUnderstandingResult } from '../domain/types';
import type { VisionProvider } from '../providers/vision/VisionProvider';
import type { OCRProvider } from '../providers/ocr/OCRProvider';
import type { LogoProvider } from '../providers/logo/LogoProvider';
import type { SceneProvider } from '../providers/scene/SceneProvider';
import { readObjectCrops } from './objectCrops';
import type { ProviderCallMeta } from '../domain/types';
import { ingestLog } from '../pipeline/ingestLog';

/**
 * Parallel fact extraction: vision ‖ OCR ‖ logo ‖ scene.
 * Partial failures yield empty slices — never throws for a single provider.
 */
export class CompositeMediaUnderstanding implements MediaUnderstandingProvider {
  readonly name = 'composite-mu';

  constructor(
    private readonly vision: VisionProvider,
    private readonly ocr: OCRProvider,
    private readonly logo: LogoProvider,
    private readonly scene: SceneProvider,
    private readonly maxCrops = 0,
    private readonly cloudFrames?: { ocr: number; logo: number },
  ) {}

  private cropsAttempted = 0;
  private readonly sampled = {ocr: new Set<number>(), logo: new Set<number>()};

  async recoverIdentifiers(input:MediaUnderstandingInput, facts:MediaUnderstandingResult) {
    const crops=await readObjectCrops(input,facts.objects,this.ocr,this.maxCrops-this.cropsAttempted,true);
    this.cropsAttempted+=crops.attempted;
    facts.ocr.push(...crops.lines);
    (facts.providerMeta.calls??=[]).push(...crops.calls);
  }

  async analyze(input: MediaUnderstandingInput): Promise<MediaUnderstandingResult> {
    const { frames, ingestId, traceId } = input;
    ingestLog('info', 'media_understanding.started', {
      ingestId,
      traceId,
      frameCount: frames.length,
    });

    // The visual provider still sees all frames. Bound the extra, per-image
    // Cloud Vision operations across both stages of this extraction.
    const sample = (kind: 'ocr' | 'logo') => {
      if (!this.cloudFrames) return frames;
      const reserve = kind==='ocr' && input.reserveLateOcr && this.cloudFrames.ocr>1 ? 1 : 0;
      const chosen = cloudSamples(frames,this.cloudFrames[kind]-reserve,
        kind==='ocr'?input.targetTimes:undefined,this.sampled[kind]);
      this.cloudFrames[kind]-=chosen.length;
      for(const frame of chosen)this.sampled[kind].add(frame.timestampMs);
      addResource('find_'+kind+'_frames',chosen.length);
      if(reserve)addResource('find_ocr_reserved');
      return chosen;
    };
    const ocrFrames = sample('ocr'), logoFrames = sample('logo');
    const [visionR, ocrR, logoR, sceneR] = await Promise.allSettled([
      this.vision.detectObjects({ frames, ingestId, traceId }),
      ocrFrames.length ? this.ocr.extractText({ frames:ocrFrames, ingestId, traceId }) : undefined,
      logoFrames.length ? this.logo.detectLogos({ frames:logoFrames, ingestId, traceId }) : undefined,
      this.scene.classify({ frames, ingestId, traceId }),
    ]);

    const objects = visionR.status === 'fulfilled' ? visionR.value.objects : [];
    const ocr = ocrR.status === 'fulfilled' ? ocrR.value?.lines ?? [] : [];
    const logos = logoR.status === 'fulfilled' ? logoR.value?.logos ?? [] : [];
    const scene =
      sceneR.status === 'fulfilled'
        ? sceneR.value.scene
        : { label: 'unknown', confidence: 0 };
    const activities = sceneR.status === 'fulfilled' ? sceneR.value.activities : [];

    if (visionR.status === 'rejected') {
      ingestLog('warn', 'media_understanding.vision_failed', {
        ingestId,
        message: String(visionR.reason).slice(0, 160),
      });
    }
    if (ocrR.status === 'rejected') {
      ingestLog('warn', 'media_understanding.ocr_failed', {
        ingestId,
        message: String(ocrR.reason).slice(0, 160),
      });
    }
    if (logoR.status === 'rejected') {
      ingestLog('warn', 'media_understanding.logo_failed', {
        ingestId,
        message: String(logoR.reason).slice(0, 160),
      });
    }
    if (sceneR.status === 'rejected') {
      ingestLog('warn', 'media_understanding.scene_failed', {
        ingestId,
        message: String(sceneR.reason).slice(0, 160),
      });
    }

    const calls: (ProviderCallMeta & { modality:string; frameCount:number })[] = [];
    function record(modality: string, provider: string, value: PromiseSettledResult<{meta:ProviderCallMeta}|undefined>, count: number, frameCount=frames.length) {
      if(value.status==="fulfilled" && !value.value)return;
      const meta = value.status === 'fulfilled' ? value.value!.meta : {provider, durationMs:0, outcome:'failed' as const};
      calls.push({...meta, modality, frameCount, outcome:meta.outcome ?? (count ? 'ok' : 'empty')});
    }
    record('vision', this.vision.name, visionR, objects.length);
    record('ocr', this.ocr.name, ocrR, ocr.length, ocrFrames.length);
    if (logoFrames.length) record('logo', this.logo.name, logoR, logos.length, logoFrames.length);
    record('scene', this.scene.name, sceneR, scene.confidence);
    if (this.maxCrops > 0) {
      objects.forEach((object, index) => { object.objectId = `f${object.frameIndex}-o${index}`; });
      const crops = await readObjectCrops(input, objects, this.ocr, this.maxCrops - this.cropsAttempted);
      this.cropsAttempted += crops.attempted;
      ocr.push(...crops.lines);
      calls.push(...crops.calls);
    }
    const result: MediaUnderstandingResult = {
      objects,
      logos,
      scene,
      activities,
      ocr,
      frames: frames.map((f) => ({
        index: f.index,
        timestampMs: f.timestampMs,
        storagePath: f.storagePath,
      })),
      providerMeta: {
        calls,
        failed: calls.filter(call => call.outcome === 'failed').map(call => call.modality),
        vision: this.vision.name,
        ocr: this.ocr.name,
        logo: this.logo.name,
        scene: this.scene.name,
      },
    };

    ingestLog('info', 'media_understanding.complete', {
      ingestId,
      traceId,
      calls: JSON.stringify(calls),
      objectCount: objects.length,
      ocrCount: ocr.length,
      logoCount: logos.length,
      scene: scene.label,
    });

    return result;
  }
}

// Selection affects auxiliary cloud calls only. Keep the main frame set intact.
export function cloudSamples(frames:MediaUnderstandingInput['frames'],limit:number,targets:number[]=[],
  seen=new Set<number>()) {
  const unique=new Map(frames.map(f=>[f.timestampMs,f]));
  const pool=[...unique.values()].filter(f=>!seen.has(f.timestampMs));
  const picked:typeof frames=[];
  for(const target of targets) {
    if(picked.length>=limit)break;
    const near=pool.filter(f=>Math.abs(f.timestampMs-target)<=500 &&
      !picked.some(p=>p.timestampMs===f.timestampMs))
      .sort((a,b)=>Math.abs(a.timestampMs-target)-Math.abs(b.timestampMs-target))[0];
    if(near)picked.push(near);
  }
  const rest=pool.filter(f=>!picked.some(p=>p.timestampMs===f.timestampMs));
  const count=Math.min(rest.length,limit-picked.length);
  for(let i=0;i<count;i++)picked.push(rest[Math.floor((i+0.5)*rest.length/count)]);
  return picked;
}
