import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { subscribeFindReceived } from '@/src/services/findActivityEvents';
import { findApi } from '@/src/services/findApi';
import type { TokenBalance } from '@/src/services/findClient';

/** Mount per account. Discard responses after blur, account change, or a newer refresh. */
export function useFindTokenBalance(owner: string) {
  const [balance, setBalance] = useState<TokenBalance>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useFocusEffect(useCallback(() => {
    let generation = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      const request = ++generation;
      clearTimeout(timer);
      try {
        const result = await findApi.tokenBalance(owner);
        if (request !== generation) return;
        setBalance(result);
        setFailed(false);
        if (result.enabled) {
          const delay = Date.parse(result.nextRefill) - Date.now();
          if (Number.isFinite(delay)) timer = setTimeout(read, Math.min(2147483647, delay > 0 ? delay + 500 : 30000));
        }
      } catch {
        if (request === generation) setFailed(true);
      }
    }
    void read();
    const unsubscribe = subscribeFindReceived(receipt => { if (receipt.owner === owner && receipt.created) void read(); });
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void read(); });
    return () => { generation++; clearTimeout(timer); unsubscribe(); sub.remove(); };
  }, [owner, revision]));
  return {balance, failed, refresh: () => setRevision(v => v + 1)};
}
