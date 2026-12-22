import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { readRecentSearches, rememberSearch } from '@/src/state/recentSearches';

// Serialize writes across remounts so a quick removal always wins over an earlier save.
let writes = Promise.resolve();

// The Explore screen remounts on identity changes. Guests never write to disk.
export function useRecentSearches(owner?: string) {
  const key = owner ? 'mystash:explore:recent:v1:' + owner : null;
  const [items, setItems] = useState<string[]>([]);
  const current = useRef<string[]>([]);
  const ready = useRef(!key);

  function persist(next: string[]) {
    if (!key) return;
    writes = writes.then(() => next.length
      ? AsyncStorage.setItem(key, JSON.stringify(next))
      : AsyncStorage.removeItem(key)).catch(() => {});
  }

  useEffect(() => {
    if (!key) return;
    let active = true;
    writes.then(() => AsyncStorage.getItem(key)).catch(() => null).then(raw => {
      if (!active) return;
      ready.current = true;
      const pending = current.current;
      current.current = [...pending].reverse().reduce(rememberSearch, readRecentSearches(raw));
      setItems(current.current);
      if (pending.length) persist(current.current);
    });
    return () => { active = false; };
  }, [key]);

  function update(next: string[]) {
    current.current = next;
    setItems(next);
    if (ready.current) persist(next);
  }
  return {
    items,
    remember: (query: string) => update(rememberSearch(current.current, query)),
    remove: (query: string) => update(current.current.filter(item => item !== query)),
  };
}
