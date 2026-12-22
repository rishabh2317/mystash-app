/** Comparison only. Keep ambiguous one-letter model suffixes (I, V, X) literal.
 * Require canonical Roman syntax so arbitrary combinations are not identifiers. */
export function numberedSuffix(token: string): string {
  if (token.length < 2 || !/^x{0,3}(?:ix|iv|v?i{0,3})$/i.test(token)) return token;
  const values: Record<string, number> = { i: 1, v: 5, x: 10 };
  const letters = token.toLowerCase();
  let total = 0;
  for (let i = 0; i < letters.length; i++) {
    const value = values[letters[i]];
    total += value < values[letters[i + 1]] ? -value : value;
  }
  return String(total);
}
