'use client';

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import commonZh from '../../web/src/locales/zh-CN/common.json';
import libraryZh from '../../web/src/locales/zh-CN/library.json';
import dashboardZh from '../../web/src/locales/zh-CN/dashboard.json';
import adminZh from '../../web/src/locales/zh-CN/admin.json';
import docsZh from '../../web/src/locales/zh-CN/docs.json';
import itemZh from '../../web/src/locales/zh-CN/item.json';
import homeZh from '../../web/src/locales/zh-CN/home.json';
import journalsZh from '../../web/src/locales/zh-CN/journals.json';

import commonEn from '../../web/src/locales/en/common.json';
import libraryEn from '../../web/src/locales/en/library.json';
import dashboardEn from '../../web/src/locales/en/dashboard.json';
import adminEn from '../../web/src/locales/en/admin.json';
import docsEn from '../../web/src/locales/en/docs.json';
import itemEn from '../../web/src/locales/en/item.json';
import homeEn from '../../web/src/locales/en/home.json';
import journalsEn from '../../web/src/locales/en/journals.json';

export const SUPPORTED_LANGS = ['zh-CN', 'en'];

function normalizeLanguage(language) {
  if (!language) return 'zh-CN';
  const lower = String(language).toLowerCase();
  if (lower.startsWith('zh')) return 'zh-CN';
  if (lower.startsWith('en')) return 'en';
  return SUPPORTED_LANGS.includes(language) ? language : 'zh-CN';
}

function syncDocumentLang(language) {
  if (typeof globalThis.document !== 'undefined') {
    globalThis.document.documentElement.lang = normalizeLanguage(language);
  }
}

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      'zh-CN': {
        common: commonZh,
        library: libraryZh,
        dashboard: dashboardZh,
        admin: adminZh,
        docs: docsZh,
        item: itemZh,
        home: homeZh,
        journals: journalsZh,
      },
      en: {
        common: commonEn,
        library: libraryEn,
        dashboard: dashboardEn,
        admin: adminEn,
        docs: docsEn,
        item: itemEn,
        home: homeEn,
        journals: journalsEn,
      },
    },
    fallbackLng: 'zh-CN',
    supportedLngs: SUPPORTED_LANGS,
    load: 'currentOnly',
    defaultNS: 'common',
    ns: ['common', 'library', 'dashboard', 'admin', 'docs', 'item', 'home', 'journals'],
    interpolation: { escapeValue: false },
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: 'otero.lang',
      caches: ['localStorage'],
      convertDetectedLanguage: normalizeLanguage,
    },
    react: { useSuspense: false },
  });

syncDocumentLang(i18n.language);
i18n.on('languageChanged', syncDocumentLang);

export default i18n;
