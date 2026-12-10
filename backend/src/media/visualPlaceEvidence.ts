import type { MediaUnderstandingResult } from '../domain/types';
import type { ExtractedPlaceMention } from '../place/parseReasonerPayload';

const folded = (s:string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const mentions = (line:string, phrase:string) => !!folded(phrase) && (' '+folded(line)+' ').includes(' '+folded(phrase)+' ');

// A location read from a different storefront in the same frame cannot qualify this venue.
export function groundVisualPlaces(places: ExtractedPlaceMention[], facts: MediaUnderstandingResult | null, context:string) {
  if (facts?.providerMeta.vision !== 'gemini') return places;
  return places.map(place=>{
    const groups = facts.objects.flatMap(object=>{
      const lines=facts.ocr.filter(o=>object.objectId && o.objectId===object.objectId).map(o=>o.text);
      return lines.some(line=>mentions(line,place.name)) ? [lines.join(' ')] : [];
    });
    const evidenceLines=[...groups,...context.split(/[;.!?\n]/).filter(line=>mentions(line,place.name) &&
      !places.some(other=>other.name!==place.name && mentions(line,other.name)))];
    const supported=(value:unknown) => typeof value==='string' && evidenceLines.some(line=>mentions(line,value));
    const output={...place,evidence:{...place.evidence}};
    for (const key of ['locality','city','region','country','mentionedAddress'] as const) {
      if (!supported(output[key])) output[key]=null;
    }
    if (!supported(output.evidence.branch)) delete output.evidence.branch;
    delete output.evidence.locationAliases;
    return output;
  });
}
