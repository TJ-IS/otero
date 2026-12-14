'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'otero:theme';
const LEGACY_STORAGE_KEY = 'mui-mode';

function systemTheme() {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function normalizeMode(value) {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

function applyTheme(mode) {
  if (typeof document === 'undefined') return;
  const resolved = mode === 'system' ? systemTheme() : mode;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.themeMode = mode;
  root.style.colorScheme = resolved;
  root.classList.toggle('dark', resolved === 'dark');
}

export function ThemeProvider({ children }) {
  const [mode, setModeState] = useState('system');
  const [resolved, setResolved] = useState('light');

  useEffect(() => {
    let stored = 'system';
    try {
      stored =
        localStorage.getItem(STORAGE_KEY) ||
        localStorage.getItem(LEGACY_STORAGE_KEY) ||
        document.documentElement.dataset.themeMode ||
        'system';
    } catch {}
    const next = normalizeMode(stored);
    setModeState(next);
    applyTheme(next);
    setResolved(next === 'system' ? systemTheme() : next);
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      applyTheme(mode);
      if (mode === 'system') setResolved(systemTheme());
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [mode]);

  const setMode = useCallback((next) => {
    const value = normalizeMode(next);
    setModeState(value);
    setResolved(value === 'system' ? systemTheme() : value);
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {}
    applyTheme(value);
  }, []);

  const value = useMemo(() => ({ mode, resolved, setMode }), [mode, resolved, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useAppTheme must be used inside ThemeProvider');
  return value;
}

export function ThemeBootScript() {
  const script = `(() => {
    try {
      const mode = localStorage.getItem('${STORAGE_KEY}') || localStorage.getItem('${LEGACY_STORAGE_KEY}') || 'system';
      const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const resolved = mode === 'dark' || (mode === 'system' && dark) ? 'dark' : 'light';
      const root = document.documentElement;
      root.dataset.theme = resolved;
      root.dataset.themeMode = mode;
      root.style.colorScheme = resolved;
      root.classList.toggle('dark', resolved === 'dark');
    } catch {}
  })();`;
  return <script id="otero-theme-boot" dangerouslySetInnerHTML={{ __html: script }} />;
}
