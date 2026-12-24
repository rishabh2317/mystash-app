import { normalizeProductHttpUrl } from './createStudioFlow';
import { CREATE_COPY } from './createCopy';

export const MAX_STUDIO_PRODUCT_LINKS = 5;
export type StudioProductLinkField = { id: number; value: string };

function productLink(value: string) {
  if (!/^https?:\/\/[^/\\?#\s]/i.test(value) || value.length > 4096 || /[\s\\\u0000-\u001f]/.test(value)) return null;
  const normalized = normalizeProductHttpUrl(value);
  if (!normalized) return null;
  const url = new URL(normalized);
  return url.username || url.password || url.port ? null : url;
}

export function collectStudioProductLinks(fields: StudioProductLinkField[]) {
  const urls: string[] = [], seen = new Set<string>();
  const errors: Record<number, string> = {}, duplicates: number[] = [];
  for (const field of fields) {
    const raw = field.value.trim();
    if (!raw) continue;
    const url = productLink(raw);
    if (!url) { errors[field.id] = CREATE_COPY.productLinkInvalid; continue; }
    if (seen.has(url.href)) { duplicates.push(field.id); continue; }
    seen.add(url.href);
    urls.push(raw);
    if (urls.length > MAX_STUDIO_PRODUCT_LINKS) errors[field.id] = 'Add up to five links at a time.';
  }
  return { urls, errors, duplicates, valid: urls.length > 0 && Object.keys(errors).length === 0 };
}

// Split adjacent shared links without splitting embedded redirect destinations or signed parameters.
function candidates(input: string) {
  const rows: (StudioProductLinkField & { host: string })[] = [];
  const chunks = input.trim().replace(/[,;](?=(?:https?:|www\.))/gi, ' ').split(/[\s<>"“”]+/);
  for (const chunk of chunks) {
    const start = chunk.search(/(?:^|[(\[{':：])(?:https?[:/]|[a-z]+:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}\/)/i);
    if (start < 0) continue;
    let value = chunk.slice(start).replace(/^[(\[{':：]+/, '');
    const wrapper = chunk[chunk.length - value.length - 1];
    const closing: Record<string,string> = { '(': ')', '[': ']', '{': '}', "'": "'" };
    const end = closing[wrapper];
    if (end && value.replace(/[.,!;…]+$/, '').endsWith(end)) {
      value = value.replace(/[.,!;…]+$/, '').slice(0, -1);
    } else if (chunks.length > 1 && !/[?#]/.test(value)) {
      value = value.replace(/[.,!;…]+$/, '');
    }
    // A trailing separator in prose is not part of the adjacent link.
    if (chunks.length > 1 && /,$/.test(value)) value = value.slice(0, -1);
    rows.push({ id: rows.length, value, host: productLink(value)?.hostname ?? '' });
  }
  return rows;
}

export function parseStudioLinkInput(input: string) {
  const entries = candidates(input);
  const links = collectStudioProductLinks(entries);
  return {
    ...links, entries,
    error: !links.valid && input.trim() ? Object.values(links.errors)[0] ?? CREATE_COPY.productLinkInvalid : null,
  };
}

export function removeStudioLink(input: string, id: number) {
  return candidates(input).filter(row => row.id !== id).map(row => row.value).join('\n');
}

export function orderedProducts<T extends { id: string }>(products: T[], order: string[]) {
  const ranks = new Map(order.map((id, index) => [id, index]));
  return [...products].sort((a, b) => (ranks.get(a.id) ?? order.length) - (ranks.get(b.id) ?? order.length));
}

export function moveStudioProduct(ids: string[], id: string, direction: 'first' | 'up' | 'down') {
  const from = ids.indexOf(id);
  const to = direction === 'first' ? 0 : from + (direction === 'up' ? -1 : 1);
  if (from < 0 || to < 0 || to >= ids.length) return ids;
  const next = ids.slice();
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}
