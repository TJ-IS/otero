'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

const PageActionsContext = createContext({
  toolbar: null,
  setToolbar: () => {},
  dirty: false,
  setDirty: () => {},
});

export function PageActionsProvider({ children }) {
  const [toolbar, setToolbar] = useState(null);
  const [dirty, setDirty] = useState(false);
  const value = useMemo(() => ({ toolbar, setToolbar, dirty, setDirty }), [toolbar, dirty]);
  return <PageActionsContext.Provider value={value}>{children}</PageActionsContext.Provider>;
}

export function usePageActions() {
  return useContext(PageActionsContext);
}

export function PageActions({ children }) {
  const { toolbar } = usePageActions();
  return toolbar ? createPortal(children, toolbar) : null;
}
