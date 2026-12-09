import { createCartMembershipReader } from '@/src/state/cartMembershipReader';
import { createOwnerReadFence } from '@/src/state/ownerReadFence';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useAuth } from '@/contexts/AuthContext';
import {
  addCartItem,
  CartApiError,
  fetchCartCount, fetchCartMemberships,
  removeCartItem,
  type CartItemSource,
  type CartLine,
  type RemoveCartItemReason,
} from '@/src/services/cartApi';
import { registerCartRefreshHandler } from '@/src/services/cartBoundary';
import { openProductShopping } from '@/src/services/shoppingClick';
import type { CatalogProductViewModel } from '@/src/types/catalogProduct';
import { BAG_COPY } from '@/src/ui/contracts';

export type CartStatus = 'idle' | 'loading' | 'ready' | 'error';

type CartContextValue = {
  items: CartLine[];
  itemCount: number;
  status: CartStatus;
  errorMessage: string | null;
  confirmationTitle: string|null;
  awaitingConfirmationProductId: string | null;
  purchaseConfirmVisible: boolean;
  refresh: () => Promise<void>;
  revision:number;
  hasProduct:(id:string)=>Promise<boolean>;
  addItem: (catalogProductId: string, source?: CartItemSource | null) => Promise<void>;
  removeItem: (catalogProductId: string, reason?: RemoveCartItemReason) => Promise<void>;
  beginBuy: (product: CatalogProductViewModel) => Promise<void>;
  resolvePurchaseConfirmation: (yes: boolean) => Promise<void>;
  dismissPurchaseConfirmation: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const { user, session, loading: authLoading } = useAuth();
  const fenceRef = useRef<ReturnType<typeof createOwnerReadFence> | null>(null);
  if (!fenceRef.current) fenceRef.current = createOwnerReadFence();
  const fence = fenceRef.current;
  fence.configure(user?.id ?? null);
  const [dataOwner,setDataOwner] = useState<string | null>(null);
  const dataOwnerRef = useRef<string | null>(null);
  const [items, setItems] = useState<CartLine[]>([]);
  const [itemCount, setItemCount] = useState(0);
  const [status, setStatus] = useState<CartStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [awaitingConfirmationProductId, setAwaitingConfirmationProductId] = useState<
    string | null
  >(null);
  const [purchaseConfirmVisible, setPurchaseConfirmVisible] = useState(false);
  const [confirmationTitle,setConfirmationTitle]=useState<string|null>(null);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const leftForMerchantRef = useRef(false);

  const clearLocal = useCallback(() => {
    fence.invalidate(); dataOwnerRef.current = null; setDataOwner(null);
    setItems([]);
    setItemCount(0);
    setStatus('idle');
    setErrorMessage(null);
    setAwaitingConfirmationProductId(null);
    setPurchaseConfirmVisible(false);
    leftForMerchantRef.current = false;
  }, [fence]);

  const [revision,setRevision]=useState(0);
  const owner=user?.id;
  const hasProduct=useMemo(()=>{
    return createCartMembershipReader(async ids=>owner
      ? fetchCartMemberships(owner,ids) : []);
  },[owner,revision]);

  const refresh = useCallback(async (notify=true) => {
    if (!fence.isOwner(user?.id ?? null)) return;
    if (!user || !session?.access_token) {
      clearLocal();
      return;
    }
    if (dataOwnerRef.current !== user.id) {
      dataOwnerRef.current = user.id;
      setDataOwner(user.id);
      setItems([]);
      setItemCount(0);
      setStatus('loading');
      setAwaitingConfirmationProductId(null);
      setPurchaseConfirmVisible(false);
      leftForMerchantRef.current = false;
    }
    const token = fence.begin();
    setStatus((prev) => (prev === 'ready' ? 'ready' : 'loading'));
    setErrorMessage(null);
    try {
      const count = await fetchCartCount(user.id);
      if (!fence.accepts(token)) return;
      setDataOwner(user.id);
      if(notify) setRevision(v=>v+1);
      setItemCount(count);
      setStatus('ready');
    } catch (e) {
      if (!fence.accepts(token)) return;
      const message = e instanceof CartApiError ? e.message : BAG_COPY.loadError;
      setErrorMessage(message);
      setStatus('error');
    }
  }, [clearLocal, fence, session?.access_token, user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      clearLocal();
      return;
    }
    void refresh(false);
  }, [authLoading, user, clearLocal, refresh]);

  useEffect(() => {
    registerCartRefreshHandler(refresh);
    return () => registerCartRefreshHandler(null);
  }, [refresh]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const prev = appStateRef.current;
      appStateRef.current = next;
      if (
        (prev === 'background' || prev === 'inactive') &&
        next === 'active' &&
        leftForMerchantRef.current &&
        awaitingConfirmationProductId
      ) {
        leftForMerchantRef.current = false;
        setPurchaseConfirmVisible(true);
      }
    });
    return () => sub.remove();
  }, [awaitingConfirmationProductId]);

  const addItem = useCallback(
    async (catalogProductId: string, source?: CartItemSource | null) => {
      const id = catalogProductId.trim();
      if (!id) return;
      await addCartItem(id, source,owner);
      await refresh();
    },
    [refresh,owner],
  );

  const removeItem = useCallback(
    async (catalogProductId: string, reason: RemoveCartItemReason = 'user_remove') => {
      const id = catalogProductId.trim();
      if (!id) return;
      const account = user?.id ?? null;
      if (!fence.isOwner(account)) return;
      const token = fence.begin();
      const previous = items;
      const previousCount = itemCount;
      setItems((curr) => curr.filter((line) => line.productId !== id));
      setItemCount((c) => Math.max(0, c - 1));
      try {
        await removeCartItem(id, reason,account??undefined);
        if (fence.isOwner(account)) setRevision(v=>v+1);
      } catch (e) {
        if (!fence.accepts(token)) throw e;
        setItems(previous);
        setItemCount(previousCount);
        setErrorMessage(e instanceof CartApiError ? e.message : BAG_COPY.removeError);
        await refresh();
        throw e;
      }
    },
    [fence, itemCount, items, refresh, user?.id],
  );

  const beginBuy = useCallback(async (product: CatalogProductViewModel) => {
    if (!product.catalogProductId) return;
    setConfirmationTitle(product.title);
    setAwaitingConfirmationProductId(product.catalogProductId);
    leftForMerchantRef.current = true;
    setPurchaseConfirmVisible(false);
    try {
      await openProductShopping({ catalogProductId: product.catalogProductId });
    } catch (e) {
      leftForMerchantRef.current = false;
      setAwaitingConfirmationProductId(null);
      throw e;
    }
  }, []);

  const dismissPurchaseConfirmation = useCallback(() => {
    setPurchaseConfirmVisible(false);
    setAwaitingConfirmationProductId(null);
    leftForMerchantRef.current = false;
  }, []);

  const resolvePurchaseConfirmation = useCallback(
    async (yes: boolean) => {
      const id = awaitingConfirmationProductId;
      setPurchaseConfirmVisible(false);
      setAwaitingConfirmationProductId(null);
      leftForMerchantRef.current = false;
      if (!id) return;
      if (yes) {
        await removeItem(id, 'purchase_confirmed');
      }
    },
    [awaitingConfirmationProductId, removeItem],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items: dataOwner === user?.id ? items : [],
      itemCount: dataOwner === user?.id ? itemCount : 0,
      status: dataOwner === user?.id ? status : user ? 'loading' : 'idle',
      errorMessage: dataOwner === user?.id ? errorMessage : null,
      confirmationTitle:dataOwner===user?.id && awaitingConfirmationProductId?confirmationTitle:null,
      awaitingConfirmationProductId: dataOwner === user?.id ? awaitingConfirmationProductId : null,
      purchaseConfirmVisible: dataOwner === user?.id && purchaseConfirmVisible,
      refresh, revision, hasProduct,
      addItem,
      removeItem,
      beginBuy,
      resolvePurchaseConfirmation,
      dismissPurchaseConfirmation,
    }),
    [
      dataOwner, user, confirmationTitle,
      items,
      itemCount,
      status,
      errorMessage,
      awaitingConfirmationProductId,
      purchaseConfirmVisible,
      refresh, revision, hasProduct,
      addItem,
      removeItem,
      beginBuy,
      resolvePurchaseConfirmation,
      dismissPurchaseConfirmation,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within a CartProvider');
  return ctx;
}

export function useCartOptional(): CartContextValue | null {
  return useContext(CartContext);
}
