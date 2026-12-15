'use client';

import { createContext, useContext, useEffect, useMemo } from 'react';
import { I18nextProvider } from 'react-i18next';
import { usePathname } from 'next/navigation';
import i18n from '@/i18n';
import { DEFAULT_LOCALE, LOCALE_COOKIE, localeFromPathname, normalizeLocale } from '@/lib/locales';

const LocaleContext = createContext(DEFAULT_LOCALE);

export function LocaleProvider({ locale, children }) {
  const pathname = usePathname();
  const effective = localeFromPathname(pathname) || normalizeLocale(locale);

  const instance = useMemo(
    () => i18n.cloneInstance({ lng: effective, initAsync: false }),
    [effective],
  );

  useEffect(() => {
    document.documentElement.lang = effective;
    document.cookie = `${LOCALE_COOKIE}=${effective}; path=/; max-age=31536000; samesite=lax`;
    if (i18n.resolvedLanguage !== effective) i18n.changeLanguage(effective);
  }, [effective]);

  return (
    <LocaleContext.Provider value={effective}>
      <I18nextProvider i18n={instance}>{children}</I18nextProvider>
    </LocaleContext.Provider>
  );
}

export function useLocale() {
  return useContext(LocaleContext);
}
