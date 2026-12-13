import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useCartOptional } from '@/contexts/CartContext';
import { findCartChanges } from '../state/findCartChanges';
import { useFocusEffect } from 'expo-router';
import { findApi } from '../services/findApi';
import { subscribePendingShares } from '../services/nativeShare';
import { subscribeFindReceived, takeFindReceipts } from '../services/findActivityEvents';
import { createFindActivityController } from '../state/findActivityController';

export function useFindActivity(owner: string | null) {
  const ref = useRef<ReturnType<typeof createFindActivityController> | null>(null);
  if (!ref.current) ref.current = createFindActivityController(findApi, { schedule: (fn, ms) => setTimeout(fn, ms), cancel: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) });
  const controller = ref.current;
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  useEffect(() => { controller.configure(owner); }, [controller, owner]);
  useFocusEffect(useCallback(() => {
    controller.configure(owner);
    let active = false;
    const deliver = () => {
      if (active && owner) {
        for (const receipt of takeFindReceipts(owner)) controller.received(receipt);
      }
    };
    const setActive = (value: boolean) => {
      active = value;
      controller.setActive(value);
      deliver();
    };
    const receipts = subscribeFindReceived(deliver);
    const pending = subscribePendingShares(() => { void controller.refresh(); });
    setActive(AppState.currentState === 'active');
    const app = AppState.addEventListener('change', value => setActive(value === 'active'));
    return () => { receipts(); pending(); app.remove(); controller.setActive(false); };
  }, [controller, owner]));
  const cart = useCartOptional();
  const membership = useRef<ReturnType<typeof findCartChanges> | null>(null);
  if (!membership.current) membership.current = findCartChanges();
  const visible = state.owner === owner;
  useEffect(() => {
    if (membership.current!(owner, visible ? state.items : [])) void cart?.refresh();
  }, [cart, owner, visible, state.items]);
  return { ...state, items: visible ? state.items : [], counts: visible ? state.counts : null,
    loaded: visible && state.loaded, refreshing: visible && state.refreshing,
    error: visible ? state.error : null, refresh: controller.refresh };
}
