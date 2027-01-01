import { reconcileProducts } from './reconcileProducts';
import { manufacturerHint } from '../product-intelligence/search/manufacturers';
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
  /\b(outfits?|watches|earbuds?|headphones?|mics?|microphones?|sneakers?|dresses|what i wore|shop (?:my|the)|haul|shop the look|products?|unboxing|gadgets?|gear list|buy now|affiliate links?)\b/i;
export function expectedCount(text: string): number {
  const words = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  // Mask the whole rating, including its denominator, before finding a list.
  text = text.replace(/\b\d+(?:[.,]\d+)?\s*(?:\/|out of)\s*\d+(?:[.,]\d+)?\b|\b\d+[.,]\d+\b/gi, ' ');
  const match =
    /\b(?:top|best|all|these|my|the)\s+(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\b(?![,.]\d)|\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)[ -]+(?:different |best )?(?:watches|watch collection|mics?|microphones?|headphones?|products?|earbuds|items?|models?|spots?|places?|restaurants?|cafes?|mentioned|picks?|outfits?|hotels?|cameras?)\b/i.exec(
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

// Speech can supply a search name. Only matching evidence on this specific item
// may complete an identity for the existing exact merchant-page checks.
function reconcileClipProduct(input: ProductCandidate, rows: ProductCandidate[]): ProductCandidate {
  const product = { ...input };
  const ev = product.evidence;
  if (typeof ev !== 'object' || ev.videoIdentityEvidence !== 'gemini_visual') return product;
  product.evidence = { ...ev, visualMerchantPolicy: 2 };
  const row = ev.geminiVisual;
  // Repeated narration may span a comparison. Only the uniquely matching
  // timestamped inscription may recover a suppressed spoken lookup.
  if (
    row &&
    !rows.some(
      (other) =>
        other !== input &&
        typeof other.evidence === 'object' &&
        other.evidence.geminiVisual &&
        (other.evidence.geminiVisual.seconds === row.seconds ||
          norm(other.evidence.geminiVisual.inscription) === norm(row.inscription)),
    ) &&
    !ev.discoverySpokenName &&
    row.model &&
    row.spokenModel &&
    row.spokenBrand &&
    norm(row.model) === norm(row.inscription) &&
    norm(row.model) === norm(row.spokenModel) &&
    norm(row.spokenName ?? '').replace(/ (wireless|headphones|earbuds)$/, '') ===
      norm(row.spokenBrand + ' ' + row.model) &&
    !/background|watermark|comparison|sponsor|unrelated/i.test(row.inscriptionLocation) &&
    row.inscriptionLocation &&
    /\d/.test(row.model) &&
    !ev.discoveryStyleCode &&
    !product.brand &&
    norm(product.model ?? '') === norm(row.model)
  ) {
    product.name = row.spokenBrand + ' ' + row.model;
    product.evidence = {
      ...ev,
      visualMerchantPolicy: 2,
      discoverySpokenName: product.name,
      corroboratedVideoIdentity: { brand: row.spokenBrand, model: row.model },
    };
    return product;
  }
  if (
    row?.model &&
    row.spokenModel &&
    norm(row.model) !== norm(row.spokenModel) &&
    /\d/.test(row.model) &&
    /\d/.test(row.spokenModel)
  ) {
    product.name = row.model + ' ' + row.item;
    product.evidence = {
      ...ev,
      visualMerchantPolicy: 2,
      identification: { version: 1, kind: 'possible', reason: 'generation_conflict' },
    };
    return product;
  }
  const spoken = ev.discoverySpokenName;
  if (!row || !spoken || row.spokenName !== spoken) return product;
  const { spokenBrand: brand, spokenModel: model } = row;
  const same = (a: string, b: string) => !!norm(a) && norm(a) === norm(b);
  const contains = (value: string) =>
    (' ' + norm(spoken) + ' ').includes(' ' + norm(value) + ' ') ||
    (norm(value).replaceAll(' ', '').length >= 3 &&
      norm(spoken).replaceAll(' ', '').endsWith(norm(value).replaceAll(' ', '')));
  const conflict =
    (product.brand && !contains(product.brand)) ||
    (product.model && !contains(product.model)) ||
    (ev.discoveryStyleCode && model && !same(ev.discoveryStyleCode, model)) ||
    /\b(background|sponsor|other|unrelated|comparison|watermark|neighbou?ring)\b/i.test(
      row.inscriptionLocation,
    );
  if (conflict) return product;
  // A fully named but unmarked family can only show possible listings.
  // The video claim cannot bind a product, even when a retailer sells it.
  // A short printed manufacturer and the full spoken name can differ.
  // Use the full form only to find independently named pages for that code.
  if (product.model && !product.brand && !brand && row.inscriptionLocation && /\d/.test(product.model)) {
    const code = norm(product.model).replaceAll(' ', '');
    const prefix = norm(row.inscription).split(' ')[0];
    const parts = spoken.split(/\s+/);
    const tail = parts.at(-1);
    if (
      prefix &&
      prefix.length >= 2 &&
      parts.length >= 3 &&
      norm(parts[0]) === prefix &&
      tail &&
      norm(tail) === code &&
      norm(row.inscription).replaceAll(' ', '') === prefix + code &&
      norm(row.visibleEvidence).replaceAll(' ', '').includes(norm(spoken).replaceAll(' ', ''))
    ) {
      product.evidence = { ...ev, visualMerchantPolicy: 2, visualBrandHint: parts.slice(0, -1).join(' ') };
    }
  }
  const family = manufacturerHint(spoken);
  if (
    !row.inscription &&
    !product.brand &&
    !product.model &&
    family &&
    /\d/.test(spoken) &&
    (' ' + norm(row.visibleEvidence) + ' ').includes(' ' + norm(family + ' ' + spoken) + ' ')
  ) {
    product.evidence = {
      ...ev,
      visualMerchantPolicy: 2,
      visualLookupOnly: true,
      identification: { version: 1, kind: 'possible', reason: 'unconfirmed_visual_listing' },
    };
  }
  // The generic item and timestamp stay in the observation. Never infer a brand
  // from an unbranded spoken name or turn the display label into a model.
  if (spoken.split(/\s+/).length >= 2) product.name = spoken;
  if (
    !brand ||
    !model ||
    !same(spoken, brand + ' ' + model) ||
    ev.corroboratedVideoIdentity ||
    (product.brand && !same(product.brand, brand)) ||
    (product.model && !same(product.model, model))
  )
    return product;
  const mark = norm(row.inscription);
  const brandMark = product.brand && same(product.brand, brand) && mark === norm(brand);
  const modelMark = product.model && same(product.model, model) && mark === norm(model);
  if (
    !(brandMark || modelMark) ||
    !row.inscriptionLocation ||
    !/[\p{L}]/u.test(model) ||
    !(/\d/.test(model) || (model.length >= 7 && model.includes(' ')))
  )
    return product;
  if (
    /^(?:wireless|bluetooth|over ear|in ear|noise cancelling|stereo|gaming|smart|portable|digital|usb)\b/i.test(
      model,
    )
  )
    return product;
  product.evidence = { ...ev, visualMerchantPolicy: 2, corroboratedVideoIdentity: { brand, model } };
  return product;
}

export function needsProductRecovery(products: ProductCandidate[], source: string, expected: number) {
  const comparison =
    /\b(?:vs|versus|compare|comparison|roundup|picks|ranked)\b|\b(?:best|top)\b.{0,36}\b(?:headphones|mics|microphones|cameras|smartphones|laptops|gadgets|chargers)\b/i.test(
      source,
    );
  const specific =
    /\b(?:headphones?|earbuds?|mics?|microphones?|cameras?|smartphones?|laptops?|smartwatches?|gadgets?|chargers?)\b/i.test(
      source + ' ' + products.map((p) => p.name).join(' '),
    );
  if (!specific && !comparison) return false;
  const ids = new Set(
    products.flatMap((p) => {
      const ev = typeof p.evidence === 'object' ? p.evidence : undefined;
      const model = p.model || ev?.corroboratedVideoIdentity?.model;
      // A number in speech alone cannot complete a device comparison.
      return model ? [norm(model)] : [];
    }),
  );
  // A mixed list can include legitimate unbranded items.
  const modelList = /\b(?:headphones|mics|microphones|cameras|laptops|earbuds|smartphones|gadgets)\b/i.test(
    source,
  );
  return ids.size < Math.max(modelList ? expected : 0, comparison && specific ? 2 : 1);
}

// A shorter name from speech cannot authorize a different generation when a
// visible label names a numbered successor. Keep the search lead in both cases.
export function guardVideoGenerations(rows: ProductCandidate[], labels: string[], topic = '', ocrLabels:string[]=[] ) {
  const observed = labels.map(norm);
  return rows.map((p) => {
    const ev = typeof p.evidence === 'object' ? p.evidence : undefined;
    if (!ev) return p;
    // A broad spoken family with no verifiable generation is useful for
    // discovery but cannot select a purchase destination for a device.
    if (
      ev.videoIdentityEvidence === 'gemini_visual' &&
      ev.discoverySpokenName &&
      !ev.visualLookupOnly &&
      !ev.corroboratedVideoIdentity &&
      !ev.discoveryStyleCode &&
      !p.brand &&
      !p.model &&
      !p.merchantUrl &&
      /\b(?:mics?|microphones?|headphones?|earbuds?|phones?|laptops?|cameras?)\b/i.test(
        topic + ' ' + (ev.geminiVisual?.item ?? ''),
      )
    ) {
      return {
        ...p,
        evidence: {
          ...ev,
          identification: {
            version: 1 as const,
            kind: 'possible' as const,
            reason: 'unconfirmed_clip_identity',
          },
        },
      };
    }
    const audioOnly =
      (p.sources.includes('TRANSCRIPT') || ev.transcriptMentions) &&
      !ev.videoIdentityEvidence &&
      !p.merchantUrl &&
      /\b(?:mics?|microphones?|headphones?|earbuds?|phones?|laptops?|cameras?)\b/i.test(topic + ' ' + p.name);
    const named = p.model && norm(p.model);
    if (
      audioOnly &&
      (!named || !/\d/.test(named)) &&
      !(named && [norm(topic), ...observed].some((line) => (' ' + line + ' ').includes(' ' + named + ' ')))
    ) {
      return {
        ...p,
        image: undefined,
        evidence: {
          ...ev,
          identification: {
            version: 1 as const,
            kind: 'possible' as const,
            reason: 'unconfirmed_audio_model',
          },
        },
      };
    }
    if (!p.model) return p;
    const brand = norm(p.brand ?? ''),
      model = norm(p.model);
    const key = model.startsWith(brand + ' ') ? model : brand + ' ' + model;
    if (model.length < 3 || !/[a-z]/i.test(model)) return p;
    const clash = observed.some((line) =>
      [key, model].some(
        (prefix) =>
          line.startsWith(prefix + ' ') &&
          /^\d{1,2}(?:$| (?:pro|max|plus|mini|ultra)$)/.test(line.slice(prefix.length + 1)),
      ),
    );
    if (!clash || observed.includes(key) || observed.includes(model)) {
      // The same full branded reference must be legible on a single OCR line.
      // This enables a listing check only. A text hypothesis cannot auto-bind.
      if (!clash && ev.identification?.reason==='exact_style_unconfirmed' && !ev.videoIdentityEvidence &&
          !ev.rejectedHypotheses?.length && p.sources.includes('OCR') && !!brand && /[a-z]/.test(model) &&
          /[0-9]/.test(model) && model.length>=4 && ocrLabels.some(line=>norm(line)===key) && norm(p.name)===key) {
        return {...p,evidence:{...ev,videoIdentityEvidence:'identifier_only' as const}};
      }
      return p;
    }
    return {
      ...p,
      merchantUrl: undefined,
      image: undefined,
      evidence: {
        ...ev,
        identification: { version: 1 as const, kind: 'possible' as const, reason: 'generation_conflict' },
      },
    };
  });
}

// Fold only unattributed speech/text repeats into one visual anchor.
function reconcileMentions(rows: ProductCandidate[]) {
  const compact = (v: string) =>
    norm(v)
      .replace(/ (?:headphones|earbuds|microphone|camera|laptop|smartphone)$/, '')
      .replaceAll(' ', '');
  const views = rows.filter(
    (p) =>
      typeof p.evidence === 'object' &&
      p.evidence.videoIdentityEvidence === 'gemini_visual' &&
      (p.model || p.evidence.corroboratedVideoIdentity),
  );
  if (!views.length) return rows;
  return rows.filter((p) => {
    if (
      views.includes(p) ||
      !p.model ||
      p.merchantUrl ||
      p.image ||
      !p.sources.length ||
      p.sources.some((s) => s !== 'TRANSCRIPT' && s !== 'METADATA')
    )
      return true;
    const ev = typeof p.evidence === 'object' ? p.evidence : undefined;
    const obs = observationFromEvidence(p.evidence);
    if (
      ev?.frames?.length ||
      obs?.identifiers.length ||
      obs?.attributes.some((a) => a.scope === 'identity') ||
      ev?.attributes?.some((a) => !['brand', 'model', 'type'].includes(a.attribute))
    )
      return true;
    const model = compact(p.model);
    if (model.length < 4 && !/\d/.test(model)) return true;
    const matches = views.filter((view) => {
      const v = typeof view.evidence === 'object' ? view.evidence : undefined;
      const brand = view.brand || v?.corroboratedVideoIdentity?.brand;
      if (p.brand && brand && compact(p.brand) !== compact(brand)) return false;
      const anchor = compact(view.model || v?.corroboratedVideoIdentity?.model || '');
      if (anchor === model) return true;
      return (
        p.sources.includes('TRANSCRIPT') &&
        !/\d/.test(model) &&
        anchor.startsWith(model) &&
        /^\d{1,2}$/.test(anchor.slice(model.length)) &&
        !!v?.geminiVisual &&
        compact(v.geminiVisual.inscription) === anchor
      );
    });
    if (matches.length !== 1) return true;
    const view = matches[0]!;
    view.sources = [...new Set([...view.sources, ...p.sources])];
    if (typeof view.evidence === 'object' && p.sources.includes('TRANSCRIPT'))
      view.evidence = { ...view.evidence, transcriptMentions: true };
    return false;
  });
}

export function relevantProducts(rows: ProductCandidate[], source: string, scope: BranchScope) {
  if (!scope.products) return [];
  const { venueOnly, expectedProducts: expected } = routeIntent(source, scope);
  rows = reconcileMentions(rows.map((row) => reconcileClipProduct(row, rows)));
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
      (r.evidence.videoIdentityEvidence === 'gemini_visual' || (!r.model && r.sources.includes('VISION'))) &&
      /^(?:sneakers?|shoes?|boots?|watches|wristwatch|watch|earbuds?|headphones?|bags?|backpack|shirt|jacket|dress|trousers|jeans|microphone)$/.test(n)
    ) {
      const traits = [...(observationFromEvidence(r.evidence)?.attributes ?? []),
        ...(r.evidence.attributes ?? []).filter(a=>a.frameIndex!==undefined)].filter(
            (a) =>
              a.origin === 'observed' &&
              ['colour', 'color', 'material'].includes(a.attribute) &&
              /^[\p{L} -]{2,28}$/u.test(a.value),
          )
          .map((a) => a.value);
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
    const ev = typeof r.evidence === 'object' ? r.evidence : undefined;
    const distinct = ev?.discoverySpokenName || ev?.discoveryStyleCode || ev?.corroboratedVideoIdentity;
    // Do not count a co-branding badge as a separate audio product.
    if (hasModels && /^sound by [a-z]+$/.test(n)) continue;
    if (
      hasModels &&
      !distinct &&
      !r.model &&
      /^(?:(?:true wireless|wireless|tws|bluetooth|anc) )*(?:earbuds?|headphones?|watches|cameras|shoes|products|smartphones|laptops)$/.test(
        n,
      )
    )
      continue;
    if (hasModels && !r.model && /^sound by \w+(?: earbuds?)?$/.test(n)) continue;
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
      !distinct &&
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
    const variant = [
      ...new Set(
        attrs
          .filter((a) => /^(color|colour|size|capacity|variant|pattern)$/i.test(a.attribute))
          .map((a) => a.attribute.replace(/^colour$/i, 'color') + '=' + norm(a.value)),
      ),
    ].sort();
    const key = JSON.stringify([
      norm(r.brand ?? ''),
      norm(r.model ?? ''),
      n,
      variant,
      norm(ev?.discoverySpokenName ?? ''),
      ev?.discoveryStyleCode,
      ev?.corroboratedVideoIdentity,
      observation?.identifiers?.length ? observation.identifiers : undefined,
      ev?.geminiVisual && !distinct && !r.model ? ev.geminiVisual.seconds : undefined,
    ]);
    const old = byId.get(key);
    if (!old || old.confidence < r.confidence) byId.set(key, r);
  }
  const unique = reconcileProducts([...byId.values()]);
  // A generic promotional caption can refer to the same item as a later
  // detailed view. Remove only the unmarked, unpriced text placeholder.
  return unique.filter((p) => {
    // Caption boilerplate may omit the structured brand even when the
    // complete branded title is repeated in the transcript or frame.
    const caption=norm(p.name);
    if(/^(?:wristwatch|watch)$/.test(caption) && !p.brand && !p.model && !p.price && !p.merchantUrl &&
      !p.image && p.sources.length===1 && p.sources[0]==='METADATA' &&
      unique.some(v=>v!==p && /\b(?:wristwatch|watch)\b/.test(norm(v.name)) &&
        (v.brand||v.model||norm(v.name).split(' ').length>1) && v.sources.some(s=>s!=='METADATA'))) return false;
    if(!p.model && !p.price && !p.image && !p.merchantUrl && p.sources.length===1 && p.sources[0]==='METADATA'){
      const stem=caption.replace(/ for (?:men|women|kids)$/,'');
      if(stem!==caption && stem.split(' ').length>=3){
        const matches=unique.filter(v=>v!==p && norm(v.name)===stem &&
          v.sources.some(s=>s==='TRANSCRIPT'||s==='VISION'||s==='OCR') &&
          (!p.brand||!v.brand||norm(p.brand)===norm(v.brand)) &&
          !!(p.brand||v.brand) && stem.startsWith(norm(p.brand||v.brand||'')+' '));
        if(matches.length===1)return false;
      }
    }
    if (
      p.model ||
      !p.brand ||
      p.price ||
      p.merchantUrl ||
      p.image ||
      !p.sources.every((s) => s === 'METADATA' || s === 'TRANSCRIPT')
    )
      return true;
    const generic = (s: string) =>
      norm(s)
        .replace(/\b(?:for|men|women|mens|womens|s)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const key = generic(p.name);
    const better = unique.filter(
      (v) =>
        v !== p &&
        norm(v.brand ?? '') === norm(p.brand!) &&
        !(/\b(?:men|mens)\b/.test(caption) && /\b(?:women|womens)\b/.test(norm(v.name))) &&
        !(/\b(?:women|womens)\b/.test(caption) && /\b(?:men|mens)\b/.test(norm(v.name))) &&
        (v.sources.includes('VISION') || v.sources.includes('OCR')) &&
        (generic(v.name) === key || (' ' + generic(v.name) + ' ').includes(' ' + key + ' ')),
    );
    return better.length !== 1;
  });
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
    /(?:^|\s)#(?:ad|spon|sponsored|paidpartnership)\b|\b(?:sponsored|paid partnership|paid promotion|promo code|use (?:my )?code|discount code|giveaway|(?:comment|dm|message)\s+['"‘’“”]?link|affiliate (?:link|commission)|commission on purchases)\b/i.test(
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
