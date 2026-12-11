'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const PageActionsContext = createContext({
  actions: null,
  setActions: () => {},
});

export function PageActionsProvider({ children }) {
  const [actions, setActions] = useState(null);
  const value = useMemo(() => ({ actions, setActions }), [actions]);
  return <PageActionsContext.Provider value={value}>{children}</PageActionsContext.Provider>;
}

export function usePageActions() {
  return useContext(PageActionsContext);
}

export function PageActions({ children }) {
  const { setActions } = usePageActions();
  useEffect(() => {
    setActions(children || null);
    return () => setActions(null);
  }, [children, setActions]);
  return null;
}
