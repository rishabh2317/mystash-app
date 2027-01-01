import type { ProductCandidate } from '../domain/types';
import { continuity } from '../product-observation/continuity';
import { observationFromEvidence } from '../product-observation/contract';
import { typesIn } from '../product-intelligence/search/productIdentityCompatibility';

type Row = ProductCandidate;
const key = (s?: string | null) =>
  (s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const ev = (p: Row) => (typeof p.evidence === 'object' ? p.evidence : undefined);
const title = (p: Row) => key(p.name).replace(/\bwristwatch\b/g, 'watch');
const has = (s: string, t: string) => !!t && (' ' + s + ' ').includes(' ' + t + ' ');

// A cross-channel name can refine one mention only. Do not join a family to
// two variants or allow a generic row to bridge two incompatible identities.
function compatible(a: Row, b: Row) {
  const x = ev(a),
    y = ev(b);
  if (x?.geminiVisual || y?.geminiVisual || x?.videoIdentityEvidence || y?.videoIdentityEvidence)
    return false;
  if (a.price && b.price && String(a.price) !== String(b.price)) return false;
  if (
    (a.merchantUrl || '') !== (b.merchantUrl || '') ||
    (a.image || '') !== (b.image || '') ||
    (a.currency && b.currency && a.currency !== b.currency)
  )
    return false;
  if (x?.discoveryStyleCode && y?.discoveryStyleCode && x.discoveryStyleCode !== y.discoveryStyleCode)
    return false;
  if (
    x?.identification?.reason === 'generation_conflict' ||
    y?.identification?.reason === 'generation_conflict'
  )
    return false;
  const left = title(a),
    right = title(b);
  const brands = [key(a.brand), key(b.brand)].filter(Boolean).sort((x, y) => x.length - y.length);
  const brand = brands[0] ?? '';
  const extended = brands[1] ?? brand;
  // A line can be included in the brand field only when both titles
  // explicitly include that whole line and share a model.
  const sameCode =
    !!a.model &&
    key(a.model) === key(b.model) &&
    /[a-z]/.test(key(a.model)) &&
    /[0-9]/.test(key(a.model)) &&
    key(a.model).length >= 5;
  const subBrand =
    sameCode &&
    extended.endsWith(' ' + brand) &&
    !has(left, extended) &&
    !has(right, extended) &&
    !!a.brand &&
    !!b.brand;
  if (
    !subBrand &&
    extended !== brand &&
    !(extended.startsWith(brand + ' ') && has(left, extended) && has(right, extended) && a.model && b.model)
  )
    return false;
  if (!brand || !has(left, brand) || !has(right, brand)) return false;
  if (/^(?:unknown|unbranded|generic)$/.test(brand)) return false;
  // A model may include its product line in one extraction. Permit this
  // only when both complete titles actually spell out the longer reference.
  const watchPair =
    (has(left, 'watch') && has(right, 'watch')) ||
    ((has(left, 'watch') || has(right, 'watch')) && !!(a.model || b.model) && !!a.brand && !!b.brand);
  const reference = (r: Row) =>
    watchPair
      ? key(r.model)
          .replace(/ (?:watch|wristwatch)$/, '')
          .replace(/ (?:field|chronograph)$/, '')
      : key(r.model);
  const am = reference(a),
    bm = reference(b);
  const longer = am.length > bm.length ? am : bm,
    shorter = am.length > bm.length ? bm : am;
  const sharedModel = shorter && longer.endsWith(' ' + shorter) && has(left, longer) && has(right, longer);
  const normalized = (r: Row) => {
    const observation = observationFromEvidence(r.evidence);
    const watchType =
      watchPair &&
      observation &&
      /^(?:wrist ?watch|watch|watches|field watch|analog watch)$/i.test(observation.productType ?? '');
    return {
      ...(watchType
        ? { evidence: { ...ev(r), observation: { ...observation, productType: 'watch' } } }
        : { evidence: r.evidence }),
      name: r.name,
      brand,
      model: sharedModel ? longer : reference(r),
      category: key(r.category) === 'unknown' ? null : r.category,
    };
  };
  const relation = continuity(normalized(a), normalized(b));
  if (relation === 'conflict') return false;
  if (
    (x?.objectRegions?.length || y?.objectRegions?.length) &&
    relation !== 'instance' &&
    relation !== 'identifier'
  )
    return false;
  if (x?.frames?.length && y?.frames?.length && relation === 'unknown') return false;
  const model = am || bm;
  if (model && (!has(left, model) || !has(right, model))) return false;
  const types = typesIn(left),
    other = typesIn(right);
  if (types.size && other.size && ![...types].some((t) => other.has(t))) return false;
  const traits = (p: Row) =>
    [...(ev(p)?.attributes ?? []), ...(observationFromEvidence(p.evidence)?.attributes ?? [])]
      .filter((f) =>
        /^(?:colou?r|style|material|size|pattern|capacity|variant|fit|shape)$/i.test(f.attribute),
      )
      .map((f) => f.attribute.replace('colour', 'color') + '=' + key(f.value))
      .sort()
      .join('|');
  const ta = traits(a),
    tb = traits(b);
  for (const feature of ta.split('|').filter(Boolean)) {
    const name = feature.split('=')[0];
    if (tb.split('|').some((other) => other.startsWith(name + '=') && other !== feature)) return false;
  }
  // Permit descriptor words, never different generation, size or colour tokens.
  const core = (s: string) =>
    !watchPair
      ? s
      : (watchPair && model.length >= 3 ? s.replace(/\b(?:chronograph|watch)\b/g, ' ') : s)
          .replace(/\b(?:analog|analogue|dress|field|classic|digital)\b/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
  if (/\bdigital\b/.test(left + ' ' + right) && /\banalog(?:ue)?\b/.test(left + ' ' + right)) return false;
  const exactCode = model && /[0-9]/.test(model) && model.length >= 5 && key(a.model) === key(b.model);
  const extra = (name: string, other: string) => name.split(' ').filter((t) => !has(other, t));
  if (has(left, 'chronograph') !== has(right, 'chronograph') && has(left, 'field') !== has(right, 'field'))
    return false;
  const labelL = core(left),
    labelR = core(right);
  if (labelL !== labelR) {
    if (!exactCode) return false;
    const l = extra(labelL, labelR),
      r = extra(labelR, labelL);
    if (
      (l.length && r.length) ||
      [...l, ...r].some((t) => !['green', 'black', 'brown', 'silver', 'blue', 'white', 'red'].includes(t))
    )
      return false;
    if (!a.brand || !b.brand) {
      const unbranded = a.brand ? right : left;
      if (
        !unbranded.endsWith(' ' + left) &&
        !unbranded.endsWith(' ' + right) &&
        !unbranded.includes(' ' + brand + ' ' + model + ' ')
      )
        return false;
    }
  }
  if (!model && !types.size && !other.size) return false;
  return (
    !!model ||
    relation !== 'unknown' ||
    a.sources.some((s) => !b.sources.includes(s)) ||
    b.sources.some((s) => !a.sources.includes(s))
  );
}
export function reconcileProducts(rows: Row[]) {
  const paired = new Map<number, number[]>();
  const add = (i: number, j: number) => paired.set(i, [...(paired.get(i) ?? []), j]);
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) {
      if (compatible(rows[i]!, rows[j]!)) {
        add(i, j);
        add(j, i);
      }
    }
  return rows.flatMap((p, i) => {
    const links = paired.get(i);
    if (!links || links.length !== 1 || paired.get(links[0]!)?.length !== 1) return [p];
    const j = links[0]!;
    if (j < i) return [];
    const q = rows[j]!;
    const score = (r: Row) =>
      Number(!!r.model) * 16 +
      Number(!!r.brand) * 8 +
      Number(!!r.price) * 4 +
      Number(!ev(r)?.identification) * 2 +
      r.confidence;
    const [main, other] = score(q) > score(p) ? [q, p] : [p, q];
    const a = ev(main),
      b = ev(other);
    const frames = [
      ...new Map([...(a?.frames ?? []), ...(b?.frames ?? [])].map((f) => [f.frameIndex, f])).values(),
    ];
    const evidence =
      a && b
        ? {
            ...b,
            ...a,
            identification: a.identification,
            frames,
            frameCount: frames.length,
            observation: a.observation ?? b.observation,
            objectRegions: a.objectRegions?.length ? a.objectRegions : b.objectRegions,
            transcriptMentions: a.transcriptMentions || b.transcriptMentions,
            ocrMentions: a.ocrMentions || b.ocrMentions,
            attributes: [...(a.attributes ?? []), ...(b.attributes ?? [])],
            logoHits: [...new Set([...(a.logoHits ?? []), ...(b.logoHits ?? [])])],
            stages: [...new Set([...(a.stages ?? []), ...(b.stages ?? [])])],
          }
        : (a ?? b ?? main.evidence);
    return [
      {
        ...main,
        ...(other.price && !main.price ? { price: other.price, currency: other.currency } : {}),
        evidence,
        sources: [...new Set([...main.sources, ...other.sources])],
      },
    ];
  });
}
