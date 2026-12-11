'use client';

import { createContext, useContext, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import i18n from '@/i18n';
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  SUPPORTED_LOCALES,
  localeFromPathname,
  normalizeLocale,
} from '@/lib/locales';

const LocaleContext = createContext(DEFAULT_LOCALE);

export function LocaleProvider({ locale, children }) {
  const pathname = usePathname();
  const effective = localeFromPathname(pathname) || normalizeLocale(locale);

  if (i18n.resolvedLanguage !== effective) i18n.changeLanguage(effective);

  useEffect(() => {
    document.documentElement.lang = effective;
    document.cookie = `${LOCALE_COOKIE}=${effective}; path=/; max-age=31536000; samesite=lax`;
    if (i18n.resolvedLanguage !== effective) i18n.changeLanguage(effective);
  }, [effective]);

  return <LocaleContext.Provider value={effective}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  return useContext(LocaleContext);
}

export function usePathnameLocale() {
  const locale = useLocale();
  return SUPPORTED_LOCALES.includes(locale) ? locale : DEFAULT_LOCALE;
}

export { localeFromPathname };
