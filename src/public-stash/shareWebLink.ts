export async function shareWebLink(
  url: string,
  title: string,
  share: ((data: ShareData) => Promise<void>) | undefined,
  copy: (text: string) => Promise<void>,
) {
  if (share) {
    try {
      await share({ title, url });
      return 'shared' as const;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled' as const;
    }
  }
  try {
    await copy(url);
    return 'copied' as const;
  } catch {
    return 'manual' as const;
  }
}
