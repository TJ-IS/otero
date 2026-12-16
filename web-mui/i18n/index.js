import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

export const SUPPORTED_LANGS = ['zh-CN', 'en'];

export function createTranslations(locale, messages) {
  const instance = i18n.createInstance();
  instance.use(initReactI18next).init({
    lng: locale,
    resources: { [locale]: messages },
    fallbackLng: false,
    supportedLngs: SUPPORTED_LANGS,
    load: 'currentOnly',
    defaultNS: 'common',
    ns: Object.keys(messages),
    interpolation: { escapeValue: false },
    initAsync: false,
    react: { useSuspense: false },
  });
  return instance;
}
