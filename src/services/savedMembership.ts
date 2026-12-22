// Batch same-render tile reads, keeping work proportional to the visible grid.
export function savedMembership(read: (ids: string[]) => Promise<{
  ids: string[]; truncated: boolean;
}>) {
  type Request = {id: string; resolve(value: boolean): void; reject(error: unknown): void};
  let queue: Request[] = [];
  async function flush() {
    if (!queue.length) return;
    const batch = queue;
    queue = [];
    try {
      const result = await read(batch.map(item => item.id));
      const saved = new Set(result.ids);
      for (const item of batch) {
        if (!saved.has(item.id) && result.truncated) item.reject(Error('Incomplete saved list'));
        else item.resolve(saved.has(item.id));
      }
    } catch (error) {
      batch.forEach(item => item.reject(error));
    }
  }
  return (id: string) => new Promise<boolean>((resolve, reject) => {
    queue.push({id, resolve, reject});
    if (queue.length === 1) void Promise.resolve().then(flush);
    if (queue.length === 40) void flush();
  });
}
