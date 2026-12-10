import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { BBox, DetectedObject, FrameRef, OcrLine, ProviderCallMeta } from '../domain/types';
import type { MediaUnderstandingInput } from './MediaUnderstandingProvider';
import type { OCRProvider } from '../providers/ocr/OCRProvider';
import { assertImportWorkActive } from '../user-import/workContext';
import { runMediaTool } from './FrameExtractor';

export function decodedGtin(output: string): string | undefined {
  const codes = new Set<string>();
  for (const line of output.trim().split(/\r?\n/)) {
    const digits = /^(?:EAN-13|EAN-8|UPC-A):(\d+)$/.exec(line)?.[1];
    if (!digits || ![8,12,13].includes(digits.length)) continue;
    const sum = [...digits].reverse().reduce((total, n, i) => total + Number(n) * (i % 2 ? 3 : 1), 0);
    if (sum % 10 === 0) codes.add(digits);
  }
  return codes.size === 1 ? [...codes][0] : undefined;
}

function valid(box?: BBox): box is BBox {
  return !!box && [box.x,box.y,box.w,box.h].every(Number.isFinite) && box.x >= 0 && box.y >= 0
    && box.w >= 0.05 && box.h >= 0.05 && box.x + box.w <= 1 && box.y + box.h <= 1;
}

export async function readObjectCrops(input: MediaUnderstandingInput, objects: DetectedObject[], ocr: OCRProvider, limit: number, targeted = false) {
  const lines: OcrLine[] = [];
  const calls: (ProviderCallMeta & {modality:string;frameCount:number})[] = [];
  const labels = new Set<string>();
  const ordered = [...objects].sort((a,b) => b.confidence - a.confidence);
  for (const object of ordered) {
    if (labels.size >= limit) break;
    const box = object.bbox;
    const frame = input.frames.find(f => f.index === object.frameIndex);
    const key = targeted ? object.objectId : object.label;
    if (!key || (targeted && !object.identifierRecovery)) continue;
    if (!frame?.localPath || !valid(box) || !object.objectId || object.confidence < 0.6 || labels.has(key)
      || /^(person|woman|man|people)$/i.test(object.label)) continue;
    if (objects.some(other => other !== object && other.frameIndex === object.frameIndex && valid(other.bbox)
      && other.bbox.x < box.x + box.w && other.bbox.x + other.bbox.w > box.x
      && other.bbox.y < box.y + box.h && other.bbox.y + other.bbox.h > box.y)) continue;
    labels.add(key);
    const file = path.join(path.dirname(frame.localPath), `crop-${object.objectId}.jpg`);
    const cropStart = performance.now();
    try {
      const crop = await runMediaTool('ffmpeg',['-v','error','-y','-i',frame.localPath,'-vf',
        `crop=iw*${box.w}:ih*${box.h}:iw*${box.x}:ih*${box.y}`, '-frames:v','1',file]);
      if (crop.code) {
        calls.push({ modality:'crop', provider:'ffmpeg', frameCount:1, durationMs:Math.round(performance.now()-cropStart), outcome:'failed' });
        continue;
      }
      const cropped: FrameRef = { ...frame, localPath:file, base64Jpeg:undefined };
      const started = performance.now();
      const barcode = await runMediaTool('zbarimg',['--quiet',file]);
      const gtin = decodedGtin(barcode.stdout);
      calls.push({ modality:'barcode', provider:'zbar', frameCount:1, durationMs: Math.round(performance.now()-started),
        outcome: gtin ? 'ok' : [0,4].includes(barcode.code) ? 'empty' : 'failed' });
      if (gtin) lines.push({ objectId:object.objectId, frameIndex:frame.index, timestampMs:frame.timestampMs, text:gtin, decodedGtin:gtin, confidence:1 });
      else {
        const result = await ocr.extractText({ ...input, frames:[cropped] });
        calls.push({ ...result.meta, modality:'cropOcr', frameCount:1, outcome:result.meta.outcome ?? (result.lines.length ? 'ok':'empty') });
        lines.push(...result.lines.map(line => ({ ...line, objectId:object.objectId })));
      }
    } catch {
      assertImportWorkActive();
      calls.push({modality:'crop',provider:'object-crop',frameCount:1,durationMs:Math.round(performance.now()-cropStart),outcome:'failed'});
    } finally { await fs.rm(file, { force:true }); }
  }
  return {lines, calls, attempted:labels.size};
}
