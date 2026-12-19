'use client';

import { createContext, useContext, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

const PageActionsContext = createContext({
  toolbar: null,
  setToolbar: () => {},
});

export function PageActionsProvider({ children }) {
  const [toolbar, setToolbar] = useState(null);
  const value = useMemo(() => ({ toolbar, setToolbar }), [toolbar]);
  return <PageActionsContext.Provider value={value}>{children}</PageActionsContext.Provider>;
}

export function usePageActions() {
  return useContext(PageActionsContext);
}

export function PageActions({ children }) {
  const { toolbar } = usePageActions();
  return toolbar ? createPortal(children, toolbar) : null;
}
