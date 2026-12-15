import {createHash} from 'node:crypto';
import type {ContentSourceProductRecord,InsertContentSourceProductRow} from '../domain/types';
import {continuity} from '../../product-observation/continuity';
import {observationFromEvidence} from '../../product-observation/contract';

const fold=(value:string|null)=>value?.normalize('NFKC').toLowerCase().trim()??'';
type Row=InsertContentSourceProductRow;
function observationKey(row:Row) {
  return createHash('sha256').update(JSON.stringify([row.name,row.brand,row.model,row.category,
    observationFromEvidence(row.evidence),row.evidence.objectRegions??[]])).digest('hex');
}
// A title can anchor a metadata-only replay when both passes independently name
// the same product. Require the variant facts to be in that name too: two packs
// or colours can share a generic title without describing the same finding.
const phrase=(s:string)=>' '+fold(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
function titleNamesFinding(row:Row, title:string):boolean {
  const name=phrase(row.name);
  const observation=observationFromEvidence(row.evidence);
  if (!observation?.productType || row.sources.length!==1 || row.sources[0]!=='METADATA' ||
      row.evidence.distinctInstance || row.merchantUrl || !phrase(title).includes(name) ||
      name===phrase(observation.productType) || !name.includes(phrase(observation.productType))) return false;
  for (const field of ['frames','objectRegions','objectIds']) {
    const values=row.evidence[field];
    if (Array.isArray(values) && values.length) return false;
  }
  return [row.brand,row.model,observation.productLine,observation.visibleName,
    ...observation.identifiers.map(id=>id.value),
    ...observation.attributes.filter(a=>a.scope==='identity').map(a=>a.value)]
    .every(value=>!value || name.includes(phrase(value)));
}

function matches(before:ContentSourceProductRecord, next:Row,title:string):boolean {
  if(before.contentSourceId!==next.contentSourceId || before.attachmentSource)return false;
  const sameName=fold(before.name)===fold(next.name);
  const titledReplay=!!title && sameName && !before.catalogProductId && !before.discoveredProductId &&
    titleNamesFinding(before,title) && titleNamesFinding(next,title);
  let relation=continuity(before,next);
  if (relation==='conflict' && titledReplay) {
    const left=observationFromEvidence(before.evidence)!;
    const right=observationFromEvidence(next.evidence)!;
    // A metadata pass can shorten a type to its head noun (e.g. aroma diffuser → diffuser).
    // Recheck every other conflict with just that type difference normalized.
    if (phrase(left.productType!).endsWith(phrase(right.productType!)) ||
        phrase(right.productType!).endsWith(phrase(left.productType!))) {
      relation=continuity(before,{...next,evidence:{...next.evidence,observation:{...right,productType:left.productType}}});
    }
  }
  if(relation==='conflict')return false;
  if(before.evidence.refinedFinding===true && before.evidence.originalObservation===observationKey(next) &&
      (relation==='instance' || relation==='identifier'))return true;
  if((before.catalogProductId || before.discoveredProductId) &&
      (!sameName || fold(next.model)!==fold(before.model)))return false;
  if(relation==='instance' || relation==='identifier')return true;
  if (titledReplay) return true;
  // Same description can identify a replay, never establish a more specific model.
  return JSON.stringify(before.evidence.objectRegions??[])===JSON.stringify(next.evidence.objectRegions??[]) &&
    JSON.stringify(before.evidence.frames??[])===JSON.stringify(next.evidence.frames??[]) &&
    sameName && fold(before.model)===fold(next.model) && fold(before.brand)===fold(next.brand) &&
    JSON.stringify(observationFromEvidence(before.evidence))===JSON.stringify(observationFromEvidence(next.evidence));

}

/** Preserve private snapshot references and tombstones when extraction order changes.
 * A source ordinal alone is insufficient to transfer identity or an offer. */
export function progressiveRows(previous:ContentSourceProductRecord[], rows:Row[], sourceTitle = ''):Row[] {
  const used=new Set<string>();
  const occupied=new Set(previous.map(row=>row.externalId));
  return rows.map(row=>{
    const possible=previous.filter(old=>matches(old,row,sourceTitle));
    const byIdentity=possible.length===1 && rows.filter(other=>matches(possible[0]!,other,sourceTitle)).length===1
      ? possible[0] : undefined;
    const replays=possible.filter(prior=>!used.has(prior.externalId) &&
      observationKey(prior)===observationKey(row) &&
      JSON.stringify(prior.evidence.frames??[])===JSON.stringify(row.evidence.frames??[]));
    const old=byIdentity ?? (replays.length===1 ? replays[0] :
      replays.find(prior=>prior.externalId===row.externalId));
    if(old && !used.has(old.externalId)) {
      used.add(old.externalId);
      if(old.evidence.originalObservation===observationKey(row) || old.model && !row.model) return {...old};
      const refined=old.evidence.refinedFinding===true || !old.catalogProductId && !old.discoveredProductId && (fold(old.name)!==fold(row.name) || fold(old.model)!==fold(row.model) ||
        JSON.stringify(observationFromEvidence(old.evidence))!==JSON.stringify(observationFromEvidence(row.evidence)));
      const evidence={...old.evidence,...row.evidence};
      if(refined) {
        if (old.evidence.discoveryEligible===true) evidence.discoveryEligible=true;
        evidence.refinedFinding=true;
        evidence.originalObservation=old.evidence.originalObservation??observationKey(old);
        // Keep media references across partial enrichment. Exact binding remains the resolver's decision.
        const frames=[old.evidence.frames,row.evidence.frames].flatMap(v=>Array.isArray(v)?v:[]);
        evidence.frames=[...new Map(frames.map(f=>[JSON.stringify(f),f])).values()];
        if (!row.evidence.identification) delete evidence.identification;
      }
      return {...row,externalId:old.externalId,image:old.image??row.image,model:row.model??old.model,
        sources:[...new Set([...old.sources,...row.sources])],brand:row.brand??old.brand,evidence};
    }
    let id=row.externalId;
    if(occupied.has(id) || used.has(id)) {
      const hash=createHash('sha256').update(JSON.stringify([row.name,row.brand,row.model,row.category,
        observationFromEvidence(row.evidence),row.externalId])).digest('hex');
      id='hypothesis:'+hash;
      let index=0;
      while(occupied.has(id)||used.has(id)) id='hypothesis:'+hash+':'+(++index);
    }
    used.add(id);
    return {...row,externalId:id};
  });
}
