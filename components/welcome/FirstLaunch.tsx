import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePathname } from 'expo-router';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { nativeNotifications } from '@/src/notifications/nativeNotifications';

export const seenKey = 'mystash.welcome.v1.seen';
type Phase = 'checking' | 'welcome' | 'watch';
const FirstLaunchContext = createContext({ phase: 'watch' as Phase, finish: () => {} });
export const useFirstLaunch = () => useContext(FirstLaunchContext);

// Leaving the root entry via a link or notification bypasses the tour for this session.
let bypassed = false;
export function FirstLaunchProvider({ children }: React.PropsWithChildren) {
  const atEntry = usePathname() === '/';
  const [phase, setPhase] = useState<Phase>(bypassed ? 'watch' : 'checking');
  useEffect(() => {
    let current = true;
    if (!atEntry || bypassed) {
      bypassed = true;
      setPhase('watch');
      return;
    }
    Promise.all([AsyncStorage.getItem(seenKey), nativeNotifications?.getLastNotificationResponseAsync()])
      .then(([seen, response]) => {
        if (current) setPhase(seen || response ? 'watch' : 'welcome');
      })
      .catch(() => { if (current) setPhase('watch'); });
    return () => { current = false; };
  }, [atEntry]);

  function finish() {
    bypassed = true;
    setPhase('watch');
    void AsyncStorage.setItem(seenKey, '1').catch(() => {});
  }

  return <FirstLaunchContext.Provider value={{ phase: atEntry ? phase : 'watch', finish }}>
    {children}
  </FirstLaunchContext.Provider>;
}
