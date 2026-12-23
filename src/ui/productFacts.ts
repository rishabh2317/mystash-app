import { responsiveLayout } from '../theme/responsive';
import type { ProductPageView } from '@/src/types/productPage';
import type { PrivateFinding } from '@/backend/src/user-import/find/contract';
import { safeFindUrl } from './find';

export function productPhotoHeight(width: number, height: number, fontScale = 1) {
  const {stack} = responsiveLayout({width, height, fontScale});
  return Math.round(Math.min(width, height * (stack ? 0.4 : 0.5), 440) * 0.81);
}

export type ProductSummary = Pick<
  ProductPageView,
  | 'title'
  | 'brand'
  | 'heroImage'
  | 'galleryImages'
  | 'productId'
  | 'description'
  | 'category'
  | 'specifications'
>;
export type ProductFact = { attribute: string; value: string };

export function savedProductSummary(item: PrivateFinding): ProductSummary {
  return {
    productId: item.id,
    title: item.title,
    brand: item.brand,
    heroImage: safeFindUrl(item.imageUrl),
    galleryImages: [],
    description: null,
    specifications: {},
    category: item.observation?.subcategory || item.observation?.productType || null,
  };
}

const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const empty = /^(?:unknown|n\/a|null|undefined|not available|none|-)$/i;
const priority = [
  'model',
  'colour',
  'color',
  'size',
  'capacity',
  'weight',
  'volume',
  'material',
  'connectivity',
  'storage',
  'finish',
];
export function productFacts(page: ProductSummary, observed: readonly ProductFact[] = []) {
  const seen = new Set<string>();
  const facts: ProductFact[] = [];
  const name = normalize(page.title);
  const title = ' ' + name + ' ';
  const brand = normalize(page.brand ?? '');
  function add(key: string, raw: string) {
    if (typeof raw !== 'string' || typeof key !== 'string') return;
    const value = raw.trim();
    const label = key
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .trim();
    const normalized = normalize(value);
    if (!label || !normalized || empty.test(value) || normalized === brand || normalized === name) return;
    if (
      /https?:\/\/|^data:/i.test(value) ||
      /\b(?:url|image|token|confidence|debug|internal|private|id|source)\b/i.test(label)
    )
      return;
    const identity = normalize(label) + '|' + normalized;
    if (seen.has(identity)) return;
    seen.add(identity);
    facts.push({ attribute: label[0].toUpperCase() + label.slice(1), value });
  }
  if (page.category) add('Category', page.category);
  for (const [key, value] of Object.entries(page.specifications)) add(key, value);
  for (const { attribute, value } of observed) add(attribute, value);
  const chips: string[] = [];
  for (const key of priority) {
    const fact = facts.find((f) => normalize(f.attribute) === key);
    if (!fact || fact.value.length > 26) continue;
    const text = normalize(fact.value);
    if (title.includes(' ' + text + ' ') || chips.some((x) => normalize(x) === text)) continue;
    chips.push(fact.value);
    if (chips.length === 3) break;
  }
  if (
    !chips.length &&
    facts.length === 1 &&
    facts[0].attribute === 'Category' &&
    facts[0].value.length <= 36 &&
    !title.includes(' ' + normalize(facts[0].value) + ' ')
  )
    chips.push(facts[0].value);
  return { facts, chips };
}
