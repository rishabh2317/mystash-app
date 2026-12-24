export type StudioWorkspace = { input: string; order: string[]; excluded: string[] };
export const emptyWorkspace: StudioWorkspace = { input: '', order: [], excluded: [] };

export function workspaceKey(owner: string, draft?: string) {
  return 'studio.links.v1.' + owner + '.' + (draft || 'new');
}

export function readWorkspace(raw: string | null): StudioWorkspace {
  if (!raw) return emptyWorkspace;
  const data = JSON.parse(raw);
  if (typeof data?.input !== 'string' || ![data.order, data.excluded].every(
    list => Array.isArray(list) && list.every(item => typeof item === 'string'),
  )) throw Error('Invalid Studio draft');
  return data;
}

// Serialize writes with reads so a rapid switch back never restores an older paste.
export function workspaceQueue() {
  let tail = Promise.resolve();
  return <T>(operation: () => Promise<T>) => {
    const result = tail.then(operation);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}
