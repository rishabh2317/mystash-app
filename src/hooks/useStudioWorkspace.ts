import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import { emptyWorkspace, readWorkspace, workspaceKey, workspaceQueue, type StudioWorkspace } from '@/src/ui/studioWorkspace';

const enqueue = workspaceQueue();

export function useStudioWorkspace(owner?: string, draft?: string) {
  const key = owner ? workspaceKey(owner, draft) : '';
  const [state, setState] = useState({ key: '', data: emptyWorkspace });
  const [warning, warn] = useState('');
  const latest = useRef(state);
  const mountedKey = useRef(key);
  mountedKey.current = key;

  useEffect(() => {
    let active = true;
    warn('');
    if (!key) return;
    void enqueue(async () => readWorkspace(await SecureStore.getItemAsync(key)))
      .catch(() => {
        if (active) warn('Couldn’t restore unsent links on this device.');
        return emptyWorkspace;
      })
      .then(data => {
        if (!active) return;
        latest.current = { key, data };
        setState(latest.current);
      });
    return () => { active = false; };
  }, [key]);

  function update(patch: Partial<StudioWorkspace>, destination = draft) {
    if (!owner || latest.current.key !== key || mountedKey.current !== key) return;
    const nextKey = workspaceKey(owner, destination);
    const data = { ...latest.current.data, ...patch };
    latest.current = { key: nextKey, data };
    setState(latest.current);
    void enqueue(async () => {
      if (data.input || data.order.length || data.excluded.length) {
        await SecureStore.setItemAsync(nextKey, JSON.stringify(data));
      } else await SecureStore.deleteItemAsync(nextKey);
      if (nextKey !== key) await SecureStore.deleteItemAsync(key);
    }).catch(() => {
      if (mountedKey.current === nextKey) warn('Couldn’t save changes on this device. Keep Studio open.');
    });
  }

  return {
    ready: !!key && state.key === key,
    data: state.key === key ? state.data : emptyWorkspace,
    warning, update,
    clear: () => update(emptyWorkspace),
  };
}
