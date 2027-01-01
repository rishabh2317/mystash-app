import { videoVersion } from './findVideoPolicy';
import {continuity,validRegion} from '../product-observation/continuity';
import {groundObservation, observationFromEvidence} from '../product-observation/contract';
import type { MultimodalContext, ProductCandidate, ProductEvidence } from '../domain/types';
import type { ExtractedPlaceMention } from '../place/parseReasonerPayload';

export const FIND_EVIDENCE_VERSION = 'find-video-evidence-v3';
const garment = /\b(jacket|shirt|jeans|trousers|dress|coat|hoodie|sweater|skirt)\b/i;
const plain = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
function evidenceOf(p: ProductCandidate): ProductEvidence {
  const value = p.evidence && typeof p.evidence === 'object' ? p.evidence : null;
  return { ...value, summary: typeof p.evidence === 'string' ? p.evidence : typeof value?.summary === 'string' ? value.summary : '',
    frames: Array.isArray(value?.frames) ? value.frames.filter(f => f && Number.isInteger(f.frameIndex) && Number.isFinite(f.timestampMs)) : [],
    frameCount: Number.isFinite(value?.frameCount) ? value!.frameCount : 0,
    logoHits: Array.isArray(value?.logoHits) ? value.logoHits.filter(v => typeof v === 'string') : [],
    transcriptMentions: !!value?.transcriptMentions, ocrMentions: !!value?.ocrMentions,
    attributes: Array.isArray(value?.attributes) ? value.attributes.filter(v => v && typeof v.attribute === 'string' && typeof v.value === 'string') : [] };
}

/** Find-only evidence adapter. No image, merchant or catalogue fields are changed. */
export function prepareFindHypotheses(products: ProductCandidate[], ctx: MultimodalContext, stage: string): ProductCandidate[] {
  return products.filter(product => product && typeof product.name === 'string').flatMap(product => {
    let p = { ...product, brand: typeof product.brand === 'string' ? product.brand : null,
      model: typeof product.model === 'string' ? product.model : null,
      sources: Array.isArray(product.sources) ? product.sources.filter(s => typeof s === 'string') : [] };
    const ev = evidenceOf(p);
    delete ev.videoIdentityEvidence;
    delete ev.discoverySpokenName;
    delete ev.geminiVisual;
    delete ev.corroboratedVideoIdentity;
    delete ev.discoveryStyleCode;
    delete ev.imageIdentityEvidence;
    const visualOnly = p.sources.every(s => s === 'VISION' || s === 'SCENE');
    const citedFrames = (ctx.media?.frames ?? []).filter(frame => ev.frames.some(ref => ref.frameIndex === frame.index));
    const timed = ctx.transcript.cues;
    const spoken = timed?.length && citedFrames.length ? timed.filter(cue => citedFrames.some(frame =>
      frame.timestampMs >= cue.startMs - 1500 && frame.timestampMs <= (cue.endMs ?? cue.startMs) + 1500)).map(cue => cue.text).join(' ') : ctx.transcript.text;
    const sourceText = [ctx.metadata.title, ctx.metadata.description, spoken].filter(Boolean).join('\n');
    const model = p.model?.replace(/^(?:id|sku|model)\s*[:#]?\s+(?=[a-z0-9-]*\d)/i, '');
    if (model && model !== p.model && plain(sourceText).includes(plain(model))) p.model = model;
    const anchor = p.model || p.brand;
    const associatedText = anchor ? sourceText.split('\n').filter(line =>
      (` ${plain(line)} `).includes(` ${plain(anchor)} `)).join('\n') : sourceText;
    const candidates = (ctx.media?.objects ?? []).filter(o => o.confidence >= 0.6 && !/^(person|man|woman|people|boy|girl)$/i.test(o.label) &&
      (ev.frames?.some(f => f.frameIndex === o.frameIndex) || (visualOnly && (ctx.media?.objects.length ?? 0) === 1)));
    const supported = candidates.filter(object => {
      const sameFrame = candidates.filter(other => other.frameIndex === object.frameIndex);
      if (sameFrame.length === 1) return true;
      const matches = sameFrame.filter(other => plain(p.name).includes(plain(other.label)));
      return matches.length === 1 && matches[0] === object;
    });
    const visibleTypes = new Set(candidates.map(o => o.label.match(garment)?.[1]?.toLowerCase()).filter(Boolean));
    const requestedType = p.name.match(garment)?.[1]?.toLowerCase();
    const textSupportsType = requestedType && new RegExp(`\\b${requestedType}\\b`, 'i').test(sourceText);
    if (!ctx.media && requestedType && !textSupportsType && !p.model) return [];
    const conflict = !textSupportsType && requestedType && visibleTypes.size > 0 && !visibleTypes.has(requestedType);
    if (conflict) {
      // Use the linked type when unambiguous; otherwise retain a generic lead.
      // Neither correction establishes a brand/model.
      p = { ...p, name: visibleTypes.size === 1 ? candidates.find(o => garment.test(o.label))!.label : 'Clothing (type unconfirmed)', brand: null, model: null };
    }
    const attributes: NonNullable<ProductEvidence['attributes']> = [];
    for (const claim of ev.attributes ?? []) {
      if (claim.origin === 'source_text' && ['colour','material','fit','style','type'].includes(claim.attribute)
        && typeof claim.value === 'string' && claim.value.length <= 100 && plain(claim.value)
        && (` ${plain(associatedText)} `).includes(` ${plain(claim.value)} `)) {
        attributes.push({ attribute: claim.attribute, value: claim.value, origin: 'source_text' });
      }
    }
    for (const object of supported) {
      attributes.push({ attribute: 'type', value: object.label, origin: 'observed', frameIndex: object.frameIndex, timestampMs: object.timestampMs });
      for (const key of ['colour','material','fit','style','brandText','visibleIdentifier'] as const) {
        const value = object.attributes?.[key];
        if (value) attributes.push({ attribute: key, value, origin: 'observed', frameIndex: object.frameIndex, timestampMs: object.timestampMs });
      }
    }
    const claimedIds = Array.isArray(ev.objectIds) ? ev.objectIds : [];
    ev.objectIds = supported.flatMap(object => object.objectId ? [object.objectId] : []);
    ev.objectRegions = supported.flatMap(object=>{
      const label=plain(object.label);
      if (!label || ![p.name,ev.observation?.productType].some(text=>text && (' '+plain(text)+' ').includes(' '+label+' '))) return [];
      const frame=ctx.frames.find(f=>f.index===object.frameIndex && f.timestampMs===object.timestampMs);
      const region={frame:frame?.storagePath,box:object.bbox};
      return validRegion(region)?[region]:[];
    });
    const localized = (ctx.media?.ocr ?? []).filter(line => !!line.objectId && supported.some(object =>
      object.objectId === line.objectId && object.frameIndex === line.frameIndex &&
      (claimedIds.includes(object.objectId!) || plain(p.name).split(' ').some(token =>
        token.length >= 3 && plain(object.label).split(' ').includes(token))) &&
      !products.some(other => other && other !== product && typeof other.evidence === 'object' &&
        Array.isArray(other.evidence?.frames) && other.evidence.frames.some(ref => ref?.frameIndex === object.frameIndex) &&
        ((Array.isArray(other.evidence.objectIds) && other.evidence.objectIds.includes(object.objectId!)) || plain(typeof other.name === 'string' ? other.name : '').includes(plain(object.label))))));
    const frameText = localized.map(line => line.text);
    const observation = groundObservation(ev.observation, [associatedText,...frameText].join(' '),ctx.frames,supported);
    ev.observation = observation ?? undefined;
    const codes = new Set(localized.flatMap(line => line.decodedGtin ? [line.decodedGtin] : []));
    // Only an explicit model label on this object's own OCR region may
    // supply a missing reference. Never borrow a frame-level label or a price.
    const labels = new Set(frameText.flatMap(text=>[...text.matchAll(/\b(?:model(?: no\.?)?|mpn)\s*[:#]\s*([a-z0-9][a-z0-9-]{3,31})(?![\w./-])/gi)]
      .map(m=>m[1]!.toUpperCase()).filter(code=>/[A-Z]/.test(code)&&/\d/.test(code))));
    const recovered = videoVersion.getStore()==='v2' && !p.model && !codes.size && labels.size===1 && !conflict;
    if (recovered) p.model=[...labels][0]!;
    const localModel = p.model && /[0-9]/.test(p.model) && p.model.length >= 4 &&
      localized.some(line => (` ${plain(line.text)} `).includes(` ${plain(p.model!)} `)) ? p.model : null;
    if (codes.size === 1 || (codes.size === 0 && localModel)) {
      const gtin = [...codes][0];
      ev.videoIdentityEvidence = 'identifier_only';
      ev.observation = {version:1, visibleName:null, productType:p.category, subcategory:null, productLine:null,
        identification:'partial', attributes:observation?.attributes ?? [], identifiers: gtin ? [{scheme:'gtin',value:gtin}] : []};
      if(recovered && !gtin && localModel && !plain(p.name).includes(plain(localModel))) p.name=p.name+' '+localModel;
      p = {...p, brand:null, model:gtin ? null : localModel, sources:[...new Set([...p.sources, 'OCR' as const])]};
    }
    for (const key of ['brand','model'] as const) {
      const value = p[key];
      if (value && [sourceText,...frameText].some(text=>(` ${plain(text)} `).includes(` ${plain(value)} `))) attributes.push({ attribute: key, value, origin: 'source_text' });
    }
    // Scene/visual resemblance alone never establishes a branded exact product.
    if (visualOnly && !ev.videoIdentityEvidence) p = { ...p, brand: null, model: null };
    const ungroundedOcr = p.sources.includes('OCR') && !ev.videoIdentityEvidence && ![p.model,p.brand,observation?.visibleName]
      .some(value => value && [associatedText,...frameText].some(text => (` ${plain(text)} `).includes(` ${plain(value)} `)));
    const possible = ungroundedOcr || Boolean(conflict) || visualOnly || (garment.test(p.name) && !p.model);
    return [{ ...p, evidence: { ...ev, attributes, uncertainty: [...new Set(supported.flatMap(o => o.attributes?.uncertainty ?? []))], stages: [stage],
      ...(conflict ? { rejectedHypotheses: [{ reason: 'visual_type_conflict', stage }] } : {}),
      ...(possible ? { identification: { version: 1 as const, kind: 'possible' as const, reason: visualOnly ? 'visual_identity_unconfirmed' : 'exact_style_unconfirmed' } } : {}) } }];
  });
}

/** A text-only stage can settle a Find when every proposed item has a grounded identity. */
export function textSettlesFindProducts(products:ProductCandidate[], sourceText:string):boolean {
  const text=` ${plain(sourceText)} `;
  // A caption may explicitly name a second model that the first reasoning pass omitted.
  const explicitCodes = [...sourceText.matchAll(/\b(?:sku|model|product id)\s*[:#-]?\s+([a-z0-9-]{3,40})\b/gi)]
    .map(match => match[1]).filter(code => /\d/.test(code));
  if (explicitCodes.some(code => !products.some(product => {
    const observation = observationFromEvidence(product.evidence);
    return [product.model,product.name,...(observation?.identifiers.map(id => id.value) ?? [])]
      .some(value => value && (` ${plain(value)} `).includes(` ${plain(code)} `));
  }))) return false;
  return products.length>0 && products.every(product=>{
    const evidence=evidenceOf(product);
    if(evidence.identification?.kind==='possible') return false;
    const observation=observationFromEvidence(evidence);
    if(observation?.identifiers.some(id => text.includes(` ${plain(id.value)} `))) return true;
    const supported = (field:string) => evidence.attributes?.some(a=>a.attribute===field && a.origin==='source_text');
    if(supported('model')) return true;
    if(!supported('brand')) return false;
    const name=observation?.productLine ?? observation?.visibleName ?? product.name;
    const generic=new Set(plain([product.brand,product.category,observation?.productType].filter(Boolean).join(' ')).split(' '));
    return plain(name).split(' ').some(word=>word.length>=2 && !generic.has(word)) && text.includes(` ${plain(name)} `);
  });
}

/** Keep separate model/variant hypotheses; merge only the same identity. */
export function retainFindHypotheses(previous: ProductCandidate[], current: ProductCandidate[], sourceText = ''): ProductCandidate[] {
  const key = (p:ProductCandidate) => {
    const observation=observationFromEvidence(p.evidence);
    const identity=[p.name,p.brand,p.model,evidenceOf(p).discoverySpokenName].map(value=>plain(value ?? '') || value || '');
    const identifiers=observation?.identifiers.map(id=>[id.scheme,id.value]).sort() ?? [];
    const variants=observation?.attributes.filter(a=>a.scope==='identity').map(a=>[a.attribute,plain(a.value)]).sort() ?? [];
    return JSON.stringify([identity,identifiers,variants,evidenceOf(p).objectRegions??[]]);
  };
  const retained = [...previous];
  const connects=(a:ProductCandidate,b:ProductCandidate)=>{
    const left=evidenceOf(a).discoverySpokenName, right=evidenceOf(b).discoverySpokenName;
    if(left && right && plain(left)!==plain(right))return false;
    const relation=continuity(a,b);
    if(relation==='conflict') return false;
    if(key(a)===key(b))return true;
    return (relation==='instance' || relation==='identifier') && !a.model &&
      Boolean(b.model || observationFromEvidence(b.evidence)?.identifiers.length);
  };
  for (const p of current) {
    const candidates=previous.filter(before=>connects(before,p));
    const old=candidates.length===1 && current.filter(after=>connects(candidates[0]!,after)).length===1?candidates[0]:undefined;
    if(!old) {retained.push(p);continue;}
    const a = evidenceOf(old), b = evidenceOf(p);
    const unique = <T>(values: T[]) => [...new Map(values.map(value => [JSON.stringify(value), value])).values()];
    const frames = unique([...a.frames, ...b.frames]);
    retained[previous.indexOf(old)] = { ...p, sources: [...new Set([...old.sources, ...p.sources])], evidence: { ...a, ...b,
      identification: b.identification ?? (p.sources.some(s => ['TRANSCRIPT','OCR','METADATA'].includes(s))
        && b.attributes?.some(f => f.origin === 'source_text' && ['brand','model'].includes(f.attribute))
        ? undefined : a.identification),
      frames, frameCount: frames.length, attributes: unique([...(a.attributes ?? []), ...(b.attributes ?? [])]),
      uncertainty: [...new Set([...(a.uncertainty ?? []), ...(b.uncertainty ?? [])])],
      stages: [...new Set([...(a.stages ?? []), ...(b.stages ?? [])])] } };
  }
  // A bare category from the title can describe several depicted products.
  // Suppress only that placeholder, never an attributed item or a distinct model.
  const types = new Set(current.flatMap(product => {
    const evidence = evidenceOf(product);
    if (!product.sources.includes('VISION') || !evidence.summary) return [];
    const type = plain(observationFromEvidence(evidence)?.productType || product.name);
    if (!type) return [];
    return [type, type + 's', type + 'es', ...(type.endsWith('y') ? [type.slice(0,-1) + 'ies'] : [])];
  }));
  return retained.filter(product => {
    if (!previous.includes(product) || product.model) return true;
    const brand = plain(product.brand ?? '');
    const name = plain(product.name);
    // A hashtag alone is often a comparison or discovery tag. Preserve named
    // items and any brand stated outside hashtags, even for the same category.
    const tags = sourceText.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? [];
    if (brand && (!tags.some(tag => plain(tag).startsWith(brand)) ||
      (' ' + plain(sourceText.replace(/#[\p{L}\p{M}\p{N}_]+/gu, ' ')) + ' ').includes(' ' + brand + ' '))) return true;
    const type = brand && name.startsWith(brand + ' ') ? name.slice(brand.length + 1) : name;
    if (!types.has(type)) return true;
    const evidence = evidenceOf(product);
    const observed = observationFromEvidence(evidence);
    return !product.sources.includes('METADATA') || product.sources.some(source => source !== 'METADATA')
      || Boolean(evidence.frames.length || evidence.objectRegions?.length || evidence.logoHits.length
        || evidence.attributes?.length || observed?.visibleName || observed?.productLine
        || observed?.identifiers.length || observed?.attributes.length || evidence.discoveryStyleCode
        || evidence.discoverySpokenName || evidence.videoIdentityEvidence);
  });
}

/** Copy a locality only from a same-line explicit "Venue, Location" span. */
export function groundPlaceLocality(places: ExtractedPlaceMention[], text: string): ExtractedPlaceMention[] {
  return places.map(place => {
    if (place.locality || place.city || place.mentionedAddress) return place;
    for (const line of text.split('\n')) {
      const index = line.toLowerCase().indexOf(place.name.toLowerCase());
      if (index < 0) continue;
      const match = line.slice(index + place.name.length).match(/^\s*(?:,|[–—-]|\bin\b)\s*([\p{L}][\p{L} .'-]{1,60}?)(?=,|[;.!#\n]|$)/u);
      const locality = match?.[1]?.trim();
      if (!locality || /\b(and|or|near|above|below|hotel|resort|https?)\b/i.test(locality)) continue;
      return { ...place, locality, evidence: { ...place.evidence, localityProvenance: { origin: 'source_text', value: locality } } };
    }
    return place;
  });
}

// Last resort when reasoning fails or misses a clearly observed subject. Deliberately
// exclude OCR, brands, models and links: these rows are search leads only.
export function visualSearchLeads(media: NonNullable<MultimodalContext['media']>, known: ProductCandidate[], venueContext = false) {
  const leads = new Map<string,ProductCandidate>();
  for (const o of media.objects) {
    if (o.confidence < .72 || !Number.isFinite(o.confidence) ||
        !media.frames.some(f=>f.index===o.frameIndex) ||
        !/^(?:[\p{L} -]{0,36} )?(?:dress|jacket|shirt|jeans|trousers|skirt|sneakers?|shoes?|handbag|backpack|sunglasses|watch|headphones|laptop|camera|lamp|mug|sofa|chair)$/iu.test(o.label)) continue;
    const label = plain(o.label);
    // In a venue, furniture and tableware alone are weak evidence of a featured product.
    if (venueContext && (/\b(?:lamp|mug|sofa|chair)$/.test(label) || o.confidence < .85 ||
        (o.bbox && o.bbox.w*o.bbox.h < .08))) continue;
    if (known.some(p => (' '+plain(p.name)+' ').includes(' '+label+' ') ||
        (typeof p.evidence==='object' && p.evidence.attributes?.some(a=>
          a.attribute==='type' && plain(a.value)===label && a.frameIndex===o.frameIndex)))) continue;
    const traits = ['colour','material','fit','style'].flatMap(k=>{
      const v=o.attributes?.[k];
      return typeof v==='string' && /^[\p{L} -]{2,32}$/u.test(v) ? [v.trim()] : [];
    });
    if (!traits.length && !label.includes(' ')) continue;
    const words = new Set(label.split(' '));
    const details = traits.flatMap(t=>t.split(/\s+/).filter(w=>{
      if(plain(w).split(' ').every(part=>words.has(part)))return false;
      for(const part of plain(w).split(' '))words.add(part);
      return true;
    }));
    const name = [...details,o.label].join(' ').replace(/^(?:with|and|or) +/i,'');
    if (known.some(p=>plain(p.name)===plain(name))) continue;
    if (leads.has(plain(name))) continue;
    leads.set(plain(name),{name,brand:null,model:null,category:'unknown',sources:['VISION'],
      confidence:Math.min(.69,o.confidence),evidence:{
        summary:name,frames:[{frameIndex:o.frameIndex,timestampMs:o.timestampMs}],frameCount:1,
        logoHits:[],transcriptMentions:false,ocrMentions:false,
        identification:{version:1,kind:'possible',reason:'visual_identity_unconfirmed'}
      }});
  }
  return [...leads.values()];
}
