const LIMIT = 8;

export function rememberSearch(items: string[], input: string): string[] {
  const query = input.trim().replace(/\s+/g, ' ');
  if (!query || query.length > 160 || /https?:\/\//i.test(query)) return items;
  return [query, ...items.filter(item => item.toLowerCase() !== query.toLowerCase())].slice(0, LIMIT);
}

export function readRecentSearches(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.slice(0, LIMIT).reverse().reduce<string[]>((items, value) =>
      typeof value === 'string' ? rememberSearch(items, value) : items, []);
  } catch {
    return [];
  }
}
