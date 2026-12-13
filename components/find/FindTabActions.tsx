import React, { createContext, useContext, useRef } from 'react';

// Only the focused Find dashboard registers an action. Nested screens retain normal tab navigation.
const FindTabActionContext = createContext<React.RefObject<(() => void) | null> | null>(null);

export function FindTabActionProvider({ children }: React.PropsWithChildren) {
  const action = useRef<(() => void) | null>(null);
  return <FindTabActionContext.Provider value={action}>{children}</FindTabActionContext.Provider>;
}

export function useFindTabAction() {
  const action = useContext(FindTabActionContext);
  if (!action) throw new Error('Find tab actions require FindTabActionProvider');
  return action;
}
