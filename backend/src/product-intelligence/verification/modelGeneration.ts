import { numberedSuffix } from '../../domain/numberedIdentity';
import type { ProductIdentityExpectation, ProductIdentityCandidate } from '../search/productIdentityCompatibility';

const ordinal = /\b(\d{1,2})(?:st|nd|rd|th)[ -]+gen(?:eration)?\b|\bgen(?:eration)?[ -]+(\d{1,2})\b/gi;
const editionYear = /\bedition[ -]+((?:19|20)\d{2})\b|\b((?:19|20)\d{2})[ -]+edition\b/i;
const units = /^(?:[.,/]\d|[ -]+(?:gb|tb|mb|kg|g|mg|l|ml|oz|inches|inch|mm|cm|pack|pcs|pieces|years?|days?|hours?|w|watts?|mah|ft|m|pairs?)\b)/i;

function edition(text: string) {
  const match = text.match(editionYear);
  return match?.[1] ?? match?.[2];
}

function pathOf(url?: string | null) {
  if (!url) return '';
  try { return decodeURIComponent(new URL(url).pathname); } catch { return ''; }
}

/** Compare a numbered product line without rewriting source names, SKUs or merchant URLs.
 * Only the model's own family can anchor a generation. A standalone count, an
 * edition year or an identifier elsewhere on the page cannot supply one. */
export function generationComparison(expected: ProductIdentityExpectation, candidate: ProductIdentityCandidate) {
  const unchanged = { expected, candidate, conflict: false };
  if (!expected.model || !expected.brand) return unchanged;
  const model = expected.model.trim().replace(ordinal, (_, a, b) => a ?? b);
  const match = /\b([a-z]{3,})[ -]+(\d{1,2}|[ivx]+)$/i.exec(model);
  if (!match || expected.brand.toLowerCase().split(/\W+/).includes(match[1].toLowerCase())) return unchanged;
  const generation = numberedSuffix(match[2]);
  if (!/^[1-9]\d?$/.test(generation)) return unchanged;

  const path = pathOf(candidate.merchantUrl);
  const wanted = edition(expected.name ?? '');
  // A dated edition is a separate variant, not a competing generation number.
  let conflict = [candidate.title, path].some(text => !!text && !!edition(text) && edition(text) !== wanted);
  const family = new RegExp('\\b' + match[1] + '\\b', 'i');
  const suffix = new RegExp('(\\b' + match[1] + '[ -]+)([ivx]+|[0-9]{1,2})\\b', 'gi');
  let supported = false;
  function compare(text?: string | null) {
    if (!text || !family.test(text)) return text;
    return text.replace(suffix, (whole, prefix, token, index, original) => {
      const value = numberedSuffix(token);
      if (!/^\d+$/.test(value)) return whole;
      if (units.test(original.slice(index + whole.length))) return whole;
      if (value !== generation) conflict = true;
      else supported = true;
      return prefix + value;
    }).replace(ordinal, (whole, a, b, index, original) => {
      if (!family.test(original.slice(0, index))) return whole;
      if ((a ?? b) !== generation) conflict = true;
      else supported = true;
      return a ?? b;
    });
  }
  const name = compare(expected.name);
  supported = false;
  const title = compare(candidate.title);
  const candidateModel = compare(candidate.model);
  compare(path);
  // A number elsewhere (e.g. a 2-pack) must not promote a first-generation listing.
  if (!supported && [title, candidateModel, path].some(value =>
    value && value.split(/[^a-z0-9]+/i).includes(generation))) conflict = true;
  return {
    expected: { ...expected, name, model: model.replace(/\b[ivx]+$/i, numberedSuffix) },
    candidate: { ...candidate, title, model: candidateModel },
    conflict,
  };
}
