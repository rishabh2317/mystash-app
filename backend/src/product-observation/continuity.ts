import type {BBox} from '../domain/types';
import {compareAttributes, observationFromEvidence} from './contract';

export type ObjectRegion={frame:string; box:BBox};
type Candidate={name:string;brand?:string|null;model?:string|null;category?:string|null;evidence?:unknown};
const fold=(s:string|null|undefined)=>s?.normalize('NFKC').trim().toLowerCase()??'';

export function validRegion(value:unknown):value is ObjectRegion {
  const r=value as ObjectRegion|undefined, b=r?.box;
  return !!r && typeof r.frame==='string' && /^(asset:[\da-f-]{36}|image:[\da-f]{64})$/i.test(r.frame) && !!b &&
    [b.x,b.y,b.w,b.h].every(Number.isFinite) && b.x>=0 && b.y>=0 && b.w>0 && b.h>0 && b.x+b.w<=1.001 && b.y+b.h<=1.001;
}
function regions(c:Candidate):ObjectRegion[] {
  const list=(c.evidence as {objectRegions?:unknown})?.objectRegions;
  return Array.isArray(list)?list.filter(validRegion):[];
}
function sameRegion(a:ObjectRegion,b:ObjectRegion) {
  if(a.frame!==b.frame)return false;
  const x=a.box,y=b.box;
  const intersection=Math.max(0,Math.min(x.x+x.w,y.x+y.w)-Math.max(x.x,y.x)) *
    Math.max(0,Math.min(x.y+x.h,y.y+y.h)-Math.max(x.y,y.y));
  return intersection/(x.w*x.h+y.w*y.h-intersection)>=0.85;
}
export function validGtin(value:string) {
  if(!/^(?:\d{8}|\d{12,14})$/.test(value) || /^0+$/.test(value))return false;
  return [...value.padStart(14,'0')].reduce((sum,digit,i)=>sum+Number(digit)*(i%2===0?3:1),0)%10===0;
}
/** Called only within one authorized source. Detection-order IDs never cross analyses. */
export function continuity(a:Candidate,b:Candidate):'conflict'|'instance'|'identifier'|'unknown' {
  for(const key of ['brand','category','model'] as const)
    if(a[key] && b[key] && fold(a[key])!==fold(b[key]))return 'conflict';
  const x=observationFromEvidence(a.evidence), y=observationFromEvidence(b.evidence);
  if(x?.productType && y?.productType && fold(x.productType)!==fold(y.productType))return 'conflict';
  if(x && y && (compareAttributes(x.attributes.filter(v=>v.scope==='identity'),y.attributes)==='conflict' ||
    x.identifiers.some(i=>y.identifiers.some(j=>i.scheme===j.scheme && i.value!==j.value)))) return 'conflict';
  const ra=regions(a),rb=regions(b);
  const sharedFrames=new Set(ra.filter(r=>rb.some(other=>other.frame===r.frame)).map(r=>r.frame));
  for(const frame of sharedFrames) {
    const left=ra.filter(r=>r.frame===frame),right=rb.filter(r=>r.frame===frame);
    if(left.length!==1 || right.length!==1 || !sameRegion(left[0]!,right[0]!))return 'conflict';
  }
  if(sharedFrames.size)return 'instance';
  if(x?.identifiers.some(i=>i.scheme!=='sku' && (i.scheme==='gtin' ? validGtin(i.value) : !!a.brand && fold(a.brand)===fold(b.brand)) &&
      y?.identifiers.some(j=>i.scheme===j.scheme && i.value===j.value)))return 'identifier';
  return 'unknown';
}
