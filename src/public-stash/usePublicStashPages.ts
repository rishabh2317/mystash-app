import { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState, Platform } from 'react-native';
import { publicStashRequest, PublicStashApiError, type StashPage } from '../services/publicStashApi';
import { sharedReads } from '../services/sharedReads';
import { subscribeFeedReload } from '../services/feedRefresh';
import { publicShoppingCountry } from './shopping';
import { readWindow } from './window';
import { BrowsingSession } from './browsingSession';

const reads = sharedReads(20000);
subscribeFeedReload((reason) => {
  if (reason === 'visibility') reads.clear();
});
type Tab = StashPage['tab'];

export function usePublicStashPages(
  id: string,
  preview: boolean,
  viewer: string | undefined,
  tab: Tab,
  loading: boolean,
) {
  const session = useMemo(
    () =>
      new BrowsingSession(
        async (target, signal, depth, previous, cursor) => {
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
            throw Error('Invalid Stash');
          const country =
            target === 'products' && Platform.OS !== 'web'
              ? await publicShoppingCountry(viewer ?? 'guest')
              : null;
          return readWindow(
            (path) => {
              const url = country ? path + '&providers=1&' + country.query : path;
              return reads.run(JSON.stringify([viewer, url]), signal, (transport) =>
                publicStashRequest(url, { signal: transport }, viewer ?? null),
              );
            },
            id,
            target,
            preview,
            Platform.OS !== 'web',
            previous,
            cursor,
            depth,
          );
        },
        (error) => (error instanceof PublicStashApiError ? error.status : undefined),
      ),
    [id, preview, viewer, loading],
  );
  useSyncExternalStore(session.subscribe, session.revision, session.revision);
  const current = useRef(tab);
  const running = useRef<BrowsingSession | null>(null);
  useLayoutEffect(() => {
    current.current = tab;
    if (!loading && running.current === session) session.select(tab);
  }, [tab, session, loading]);
  useFocusEffect(
    useCallback(() => {
      if (loading) return;
      const suspend = () => {
        running.current = null;
        session.clear();
      };
      const resume = () => {
        if (running.current === session) return;
        if (
          Platform.OS === 'web'
            ? document.visibilityState === 'hidden'
            : AppState.currentState && AppState.currentState !== 'active'
        )
          return;
        running.current = session;
        session.select(current.current);
      };
      const invalidate = () => {
        running.current = null;
        session.clear(true);
        resume();
      };
      const unsubscribe = subscribeFeedReload((reason) => {
        if (reason === 'visibility') invalidate();
      });
      const visibility = () => (document.visibilityState === 'visible' ? resume() : suspend());
      const sub = AppState.addEventListener('change', (state) => (state === 'active' ? resume() : suspend()));
      if (Platform.OS === 'web') {
        document.addEventListener('visibilitychange', visibility);
        window.addEventListener('pagehide', suspend);
        window.addEventListener('pageshow', resume);
      }
      resume();
      return () => {
        unsubscribe();
        sub.remove();
        if (Platform.OS === 'web') {
          document.removeEventListener('visibilitychange', visibility);
          window.removeEventListener('pagehide', suspend);
          window.removeEventListener('pageshow', resume);
        }
        suspend();
      };
    }, [session, loading]),
  );
  const display = session.view(tab);
  const displayed = display.page?.tab ?? tab;
  const saveOffset = useCallback(
    (offset: number) => session.saveOffset(displayed, offset),
    [session, displayed],
  );
  const load = useCallback((cursor?: string) => session.load(tab, cursor, true), [session, tab]);
  return { ...display, load, saveOffset };
}
