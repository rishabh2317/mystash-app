/** A single public display-name token. Never use account or email metadata. */
export function stashFirstName(value: unknown): string | null {
  if (typeof value !== 'string' || /[@:/]/u.test(value)) return null;
  return value.trim().split(/\s+/u, 1)[0] || null;
}

export function publicStashTitle(username?: string, firstName?: string | null) {
  const owner = stashFirstName(firstName) ?? (username ? '@' + username : null);
  return owner ? `${owner}’s Stash` : 'Stash';
}
