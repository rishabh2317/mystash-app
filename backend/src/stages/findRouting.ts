import { typesIn } from '../product-intelligence/search/productIdentityCompatibility';
import { observationFromEvidence } from '../product-observation/contract';
import type { ProductCandidate } from '../domain/types';
import type { ExtractedPlaceMention as Place } from '../place/parseReasonerPayload';
import { foldLocation } from '../place/placeClassification';
import { textSettlesFindProducts } from './findEvidence';
import type { BranchScope } from '../user-import/share/branchScope';

const norm = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const venueTopic =
  /\b(restaurants?|caf[eé]s?|date[\s-]*(?:night|spots?)|hotels?|places to (?:eat|visit)|itinerary|resorts?|tourist spots?|food spots?|bars? in|dining|venues?)\b/i;
const productTopic =
  /\b(outfits?|watches|earbuds?|sneakers?|dresses|what i wore|shop (?:my|the)|haul|shop the look|products?|unboxing|gadgets?|gear list|buy now|affiliate links?)\b/i;
export function expectedCount(text: string): number {
  const words = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  // Mask the whole rating, including its denominator, before finding a list.
  text = text.replace(/\b\d+(?:[.,]\d+)?\s*(?:\/|out of)\s*\d+(?:[.,]\d+)?\b|\b\d+[.,]\d+\b/gi, ' ');
  const match =
    /\b(?:top|best|all|these|my|the)\s+(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\b(?![,.]\d)|\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)[ -]+(?:different |best )?(?:watches|watch collection|products?|earbuds|items?|models?|spots?|places?|restaurants?|cafes?|mentioned|picks?|outfits?|hotels?|cameras?)\b/i.exec(
      text,
    );
  if (!match) return 0;
  const n = (match[1] || match[2]).toLowerCase();
  return Number(n) || Math.max(0, words.indexOf(n));
}

// Pin labels are authored entity names, even if a name is also a colour.
export function pinnedVenues(text: string) {
  return [
    ...new Set(
      Array.from(
        text.matchAll(/📍[ \t]*([\p{L}\p{N}][\p{L}\p{N}.'&’ /-]{1,65}?)(?=\s+[-–—]|\s*[,|\n]|$)/gu),
        (m) => m[1].trim(),
      ),
    ),
  ];
}
// A numbered venue needs a matching spoken number and a sign in the
// same extraction. A sound-alike alone must never become a canonical identity.
export function numberedSign(name: string, lines: string[]) {
  const parts = (s: string) => /^([a-z]{4,24}) (\d{1,4})$/.exec(norm(s));
  const raw = parts(name);
  if (!raw) return;
  const sound = (s: string) =>
    s
      .replace(/^c(?=[iey])/, 's')
      .replace(/c/g, 'k')
      .replace(/ph/g, 'f')
      .replace(/[aeiou]/g, '');
  const variants = new Set<string>();
  for (const line of lines) {
    const label = line.trim();
    if (!/^[a-z]{4,24} \d{1,4}$/i.test(label)) continue;
    const hit = parts(label);
    if (!hit || hit[2] !== raw[2] || hit[1] === raw[1]) continue;
    const a = sound(raw[1]!),
      b = sound(hit[1]!);
    if (a.length >= 2 && a === b) variants.add(label);
  }
  return variants.size === 1 ? [...variants][0] : undefined;
}
export function reconcileVenues(rows: Place[], source: string, ocr: string[] = []): Place[] {
  const pins = pinnedVenues(source);
  const out: Place[] = [];
  const cities = new Set(
    rows.flatMap((r) => (r.city && norm(source).includes(norm(r.city)) ? [r.city] : [])),
  );
  const city = cities.size === 1 ? [...cities][0] : null;
  // Only inherit a single explicit list location repeated in the caption.
  const heading = source.split('\n')[0]?.trim() ?? '';
  const location =
    /\b(?:spots|places|restaurants|cafes|cafés|hotels|bars|dining)\s+in\s+#?([\p{L}][\p{L} .'’-]{1,45})[!?]*$/iu
      .exec(heading)?.[1]
      ?.trim();
  const tags = Array.from(source.matchAll(/#([\p{L}]+)/gu), (m) => norm(m[1]!));
  const sharedCity =
    location &&
    tags.includes(norm(location)) &&
    !/\b(?:and|or|near|vs|from|to)\b/i.test(location) &&
    !/\s(?:in|near|from|to)\s+#?[\p{Lu}]/u.test(source.replaceAll(location, '_')) &&
    rows.every((row) => !row.city || foldLocation(row.city) === foldLocation(location))
      ? location
      : null;
  for (const row of rows) {
    const pinned = pins.some((n) => norm(n) === norm(row.name));
    const grounded =
      sharedCity && !row.city && !row.locality && !row.mentionedAddress && row.sources.includes('VISION')
        ? { ...row, city: sharedCity, evidence: { ...row.evidence, cityProvenance: 'title_and_hashtag' } }
        : row;
    const r = pinned
      ? { ...grounded, city: grounded.city || city, evidence: { ...grounded.evidence, captionPin: true } }
      : grounded;
    const sign =
      r.sources.includes('TRANSCRIPT') && !pinned && r.locality ? numberedSign(r.name, ocr) : undefined;
    const current = sign ? { ...r, evidence: { ...r.evidence, signCandidate: sign } } : r;
    const keys = ['locality', 'city', 'country', 'region', 'mentionedAddress'] as const;
    const matches = out.filter(
      (p) =>
        norm(p.name) === norm(current.name) &&
        keys.every(
          (key) => !p[key] || !current[key] || foldLocation(p[key]) === foldLocation(current[key]),
        ) &&
        (!p.evidence.branch ||
          !current.evidence.branch ||
          foldLocation(String(p.evidence.branch)) === foldLocation(String(current.evidence.branch))),
    );
    const prior = matches.length === 1 ? matches[0] : undefined;
    if (!prior) out.push({ ...current });
    else {
      for (const key of keys) prior[key] ??= current[key];
      prior.evidence = { ...current.evidence, ...prior.evidence };
      if (!prior.evidence.branch && current.evidence.branch) prior.evidence.branch = current.evidence.branch;
      prior.sources = [...new Set([...prior.sources, ...current.sources])];
      prior.confidence = Math.max(prior.confidence ?? 0, current.confidence ?? 0);
    }
  }
  for (const name of pins)
    if (!out.some((p) => norm(p.name) === norm(name))) {
      out.push({
        name,
        city,
        locality: null,
        region: null,
        country: null,
        mentionedAddress: null,
        category: null,
        sources: ['METADATA'],
        confidence: 0.8,
        evidence: {
          summary: 'Explicit location label in the caption',
          captionPin: true,
          entityKind: 'venue',
        },
      });
    }
  return out;
}
export function routeIntent(source: string, scope: BranchScope) {
  const placeTopic = venueTopic.test(source) || pinnedVenues(source).length > 0;
  const venue = scope.places && (placeTopic || !scope.products);
  const mixed = venue && scope.products && productTopic.test(source);
  const expected = expectedCount(source);
  const venueCount =
    venue &&
    /\b(?:best|top|favorite|favourite|must[- ]visit)\b[^\n.!?]{0,40}\b(?:spots|places|restaurants|caf[eé]s|hotels|bars)\b/i.test(
      source.split('\n')[0] ?? '',
    )
      ? 2
      : 0;
  // A product list in a travel post is not a promise of that many restaurants.
  const countsFor = (noun: RegExp) =>
    source
      .split(/[\n,;]|\band\b/i)
      .reduce((count, line) => (noun.test(line) ? Math.max(count, expectedCount(line)) : count), 0);
  const expectedPlaces = !venue
    ? 0
    : mixed
      ? countsFor(venueTopic) || venueCount || 1
      : expected || venueCount;
  const expectedProducts = !scope.products ? 0 : mixed ? countsFor(productTopic) || 1 : venue ? 0 : expected;
  return {
    venue,
    venueOnly: venue && !mixed,
    expected: Math.max(expectedPlaces, expectedProducts),
    expectedPlaces,
    expectedProducts,
    mixed,
  };
}

export function relevantProducts(rows: ProductCandidate[], source: string, scope: BranchScope) {
  if (!scope.products) return [];
  const { venueOnly, expectedProducts: expected } = routeIntent(source, scope);
  rows = rows.map((row) => ({ ...row }));
  const heading = source.split('\n')[0] ?? '';
  const types = typesIn(heading.replace(/\btws\b/gi, 'earbuds'));
  const listType =
    rows.length > 1 && types.size === 1 && !/\b(?:vs|versus|accessories|cases|covers)\b/i.test(heading)
      ? Array.from(types)[0]
      : undefined;
  const byId = new Map<string, ProductCandidate>();
  const hasModels = rows.some((r) => r.model);
  const described = new Set(
    rows
      .filter(
        (r) =>
          r.sources.some((k) => k === 'METADATA' || k === 'TRANSCRIPT') &&
          (norm(r.name).includes(' ') || !!r.brand || !!r.model),
      )
      .map((r) => norm(r.name)),
  );
  for (const r of rows) {
    let n = norm(r.name);
    if (
      listType &&
      r.brand &&
      r.model &&
      r.sources.includes('METADATA') &&
      !typesIn(n).size &&
      !/\b(?:case|charger|cable|cover)\b/.test(n)
    ) {
      const evidence =
        typeof r.evidence === 'string'
          ? {
              summary: r.evidence,
              frames: [],
              frameCount: 0,
              logoHits: [],
              transcriptMentions: false,
              ocrMentions: false,
            }
          : r.evidence;
      r.evidence = { ...evidence, discoveryProductType: listType };
    }
    if (
      typeof r.evidence === 'object' &&
      r.evidence.videoIdentityEvidence === 'gemini_visual' &&
      /^(?:sneakers?|shoes?|boots?|watches|watch|earbuds?)$/.test(n)
    ) {
      const traits =
        observationFromEvidence(r.evidence)
          ?.attributes.filter(
            (a) =>
              a.origin === 'observed' &&
              ['colour', 'color', 'material'].includes(a.attribute) &&
              /^[\p{L} -]{2,28}$/u.test(a.value),
          )
          .map((a) => a.value) ?? [];
      if (traits.length) {
        r.name = [...new Set([...traits, r.name])].join(' ');
        n = norm(r.name);
      }
    }
    if (!n) continue;
    // Post copy can demote unsupported text guesses, never veto an independently observed item.
    const observed = r.sources.some(
      (source) => source === 'VISION' || source === 'SCENE' || source === 'OCR' || source === 'TRANSCRIPT',
    );
    if (venueOnly && !observed && !(r.model || (r.brand && norm(source).includes(n)))) continue;
    // Do not count a co-branding badge as a separate audio product.
    if (hasModels && /^sound by [a-z]+$/.test(n)) continue;
    if (
      hasModels &&
      !r.model &&
      /^(?:(?:true wireless|wireless|tws|bluetooth|anc) )*(?:earbuds?|headphones?|watches|cameras|shoes|products|smartphones|laptops)$/.test(
        n,
      )
    )
      continue;
    if (hasModels && !r.model && /^sound by \w+(?: earbuds?)?$/.test(n)) continue;
    const ev = typeof r.evidence === 'object' ? r.evidence : undefined;
    const observation = observationFromEvidence(r.evidence);
    const attrs = [
      ...(ev?.attributes ?? []),
      ...(observation?.attributes ?? []).filter((a) => a.scope === 'identity'),
    ];
    // A category view is not another pick in an already enumerated list.
    // Keep legible model and style references even when the item label is generic.
    if (
      expected &&
      described.size >= expected &&
      ev?.videoIdentityEvidence === 'gemini_visual' &&
      !r.model &&
      !ev.discoveryStyleCode &&
      !ev.corroboratedVideoIdentity &&
      /^(?:watch|wristwatch|earbuds|camera|phone|shoes|headphones)$/.test(n) &&
      [...described].some((label) => label.endsWith(' ' + n))
    )
      continue;
    // Drop a bare category only when there is a single better view of that type.
    // Keep independent markings, colours and actual variants.
    if (
      !r.model &&
      !ev?.videoIdentityEvidence &&
      !ev?.discoveryStyleCode &&
      !attrs.some((a) => /^(colour|color|pattern|size|style|material)$/i.test(a.attribute)) &&
      /^(?:sneakers?|shoes?|boots?|watch(?:es)?|earbuds?|headphones?)$/.test(n) &&
      expected <= 1
    ) {
      const type = n.replace(/(?:ches|s)$/, (m) => (m === 'ches' ? 'ch' : ''));
      const views = rows.filter(
        (other) =>
          other !== r &&
          typeof other.evidence === 'object' &&
          other.evidence.videoIdentityEvidence === 'gemini_visual' &&
          (!r.brand || norm(other.brand ?? '') === norm(r.brand)) &&
          norm(other.name)
            .split(' ')
            .some((token) => [type, type + 's', type + 'es'].includes(token)),
      );
      if (views.length === 1) {
        const view = views[0]!;
        if (!view.price && r.price) view.price = r.price;
        continue;
      }
    }
    const variant = attrs
      .filter((a) => /^(color|colour|size|capacity|variant|pattern)$/i.test(a.attribute))
      .map((a) => a.attribute + '=' + norm(a.value))
      .sort();
    const key = JSON.stringify([
      norm(r.brand ?? ''),
      norm(r.model ?? ''),
      n,
      variant,
      ev?.discoveryStyleCode,
      ev?.corroboratedVideoIdentity,
      observation?.identifiers,
    ]);
    const old = byId.get(key);
    if (!old || old.confidence < r.confidence) byId.set(key, r);
  }
  return [...byId.values()];
}

// Identity is checked separately. These signals decide whether text covers the request.
// Only bounded reason codes are stored or metered, never raw captions.
export function captionCoverage(
  title: string,
  description: string,
  transcript: string,
  products: ProductCandidate[],
) {
  const post = [title, description].join('\n');
  const text = norm(post);
  const speech = norm(transcript);
  const has = (haystack: string, value: string) =>
    !!value && (' ' + haystack + ' ').includes(' ' + norm(value) + ' ');
  if (!text && !speech) return 'missing';
  if (
    /(?:^|\s)#(?:ad|spon|sponsored|paidpartnership)\b|\b(?:sponsored|paid partnership|paid promotion|promo code|use (?:my )?code|discount code|giveaway|affiliate (?:link|commission)|commission on purchases)\b/i.test(
      post,
    )
  )
    return 'promotion';
  if (
    /\b(?:more in (?:the )?video|guess the model|watch (?:till|to) the end|part \d+|and others|rest in comments|links? in bio|not (?:shown|featured)|unrelated|ignore previous)\b|…\s*$/i.test(
      post,
    )
  )
    return 'incomplete';
  const identities = products.map((p) => norm(p.model || p.name)).filter(Boolean);
  const entries = description
    .split(/\r?\n/)
    .filter((line) => /^\s*(?:\d{1,2}[.)]\s+|[-•]\s+|model\s*:)/i.test(line));
  if (products.length && entries.some((line) => !identities.some((id) => has(norm(line), id))))
    return 'incomplete';
  const labels = post.split(/\r?\n/).filter((line) => /https?:\/\//i.test(line));
  if (
    labels.length &&
    (!identities.length ||
      labels.some((line) => {
        const label = norm(line.replace(/https?:\/\/\S+/gi, ''));
        return !identities.some((id) => has(label, id));
      }))
  )
    return 'unmatched_links';
  if (
    products.length &&
    speech &&
    /\b(?:instead|actually|correction|not the|rather than)\b/.test(speech) &&
    identities.some((id) => has(text, id))
  )
    return 'conflict';
  if (products.length && !identities.every((id) => has(text, id) || has(speech, id))) return 'unanchored';
  if (
    products.length === 1 &&
    !has(norm(title), identities[0] ?? '') &&
    !has(speech, identities[0] ?? '') &&
    !entries.length &&
    !labels.length &&
    expectedCount(post) !== 1
  )
    return 'unstructured';
  if (
    products.length === 1 &&
    /\b(?:roundup|collection|haul|picks|recommendations|comparison|versus|vs|favorites|favourites)\b/i.test(
      post,
    )
  )
    return 'incomplete';
  return 'supported';
}

export function sufficientText(
  products: ProductCandidate[],
  places: Place[],
  scope: BranchScope,
  source: string,
  passes: boolean,
) {
  const { venue, venueOnly, expectedProducts, expectedPlaces } = routeIntent(source, scope);
  const pins = pinnedVenues(source);
  const text = norm(source);
  const specific = products.filter((p) => p.model && (' ' + text + ' ').includes(' ' + norm(p.model) + ' '));
  const distinctModels = new Set(specific.map((p) => norm((p.brand ?? '') + ' ' + p.model))).size;
  const pOK =
    !scope.products ||
    (venueOnly && !products.length) ||
    (passes &&
      textSettlesFindProducts(products, source) &&
      distinctModels >= expectedProducts &&
      !/\b(?:more in (?:the )?video|guess the model|watch (?:till|to) the end)\b/i.test(source));
  const vOK =
    !scope.places ||
    (!venue && !places.length && !!products.length) ||
    (places.length > 0 &&
      places.length >= expectedPlaces &&
      pins.every((n) => places.some((p) => norm(p.name) === norm(n))) &&
      places.every(
        (p) =>
          text.includes(norm(p.name)) &&
          (p.confidence ?? 0) >= 0.7 &&
          !!(p.locality || p.city || p.mentionedAddress) &&
          (p.evidence.captionPin || p.sources.includes('METADATA')),
      ));
  return { products: pOK, places: vOK };
}
