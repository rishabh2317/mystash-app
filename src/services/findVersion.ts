import AsyncStorage from '@react-native-async-storage/async-storage';

export type FindVersion = 'v1' | 'v2';
export const chooseFindVersion = __DEV__ && process.env.EXPO_PUBLIC_FIND_VERSION_SELECTOR === 'true';
const key = 'mystash.staging.find.videoVersion';
let choice: FindVersion = 'v2';
let changed = false;
const listeners = new Set<() => void>();
function update(value: FindVersion) {
  choice = value;
  listeners.forEach(listener => listener());
}
const ready = chooseFindVersion ? AsyncStorage.getItem(key).then(value => {
  if (!changed && (value === 'v1' || value === 'v2')) update(value);
}).catch(() => undefined) : Promise.resolve();

export const findVersion = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  current: () => choice,
  select(value: FindVersion) {
    changed = true;
    update(value);
    void AsyncStorage.setItem(key, value).catch(() => undefined);
  },
  async selected() {
    await ready;
    return chooseFindVersion ? choice : undefined;
  },
};
