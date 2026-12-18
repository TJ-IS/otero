'use client';

import { createContext, use, useContext, useEffect, useMemo } from 'react';
import { I18nextProvider } from 'react-i18next';
import { useLocation } from 'react-router';
import { createTranslations } from '@/i18n';
import { dictionary, sectionName } from '@/i18n/resources';
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  localeFromPathname,
  normalizeLocale,
  stripLocale,
} from '@/lib/locales';

const LocaleContext = createContext(DEFAULT_LOCALE);

export function LocaleProvider({ locale, messages, children }) {
  const pathname = useLocation().pathname || '/';
  const effective = localeFromPathname(pathname) || normalizeLocale(locale);

  const section = sectionName(stripLocale(pathname).split('/')[1]);
  const { bundles } =
    locale === effective && messages.section === section
      ? messages
      : use(dictionary(effective, section, locale === effective ? messages : null));
  const instance = useMemo(() => createTranslations(effective, bundles), [effective, bundles]);

  useEffect(() => {
    document.documentElement.lang = effective;
    document.cookie = `${LOCALE_COOKIE}=${effective}; path=/; max-age=31536000; samesite=lax`;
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
