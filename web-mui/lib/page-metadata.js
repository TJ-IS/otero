import enCommon from '@/locales/en/common.json';
import zhCommon from '@/locales/zh-CN/common.json';

const COMMON = {
  en: enCommon,
  'zh-CN': zhCommon,
};

const SITE_NAME = 'Otero';
const OG_LOCALE = { en: 'en_US', 'zh-CN': 'zh_CN' };

function lookup(values, key) {
  return key.split('.').reduce((value, part) => value?.[part], values);
}

export function commonT(locale, key, vars = {}) {
  const template = lookup(COMMON[locale] || COMMON.en, key) ?? lookup(COMMON.en, key) ?? key;
  if (typeof template !== 'string') return key;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name) =>
    vars[name] == null ? `{{${name}}}` : String(vars[name]),
  );
}

export function siteOrigin() {
  return process.env.PUBLIC_BASE_URL || 'https://ais-basket.xyz';
}

export function localePath(locale, path = '/') {
  const suffix = path === '/' ? '' : path.startsWith('/') ? path : `/${path}`;
  return `/${locale}${suffix}`;
}

export function absoluteLocaleUrl(locale, path = '/') {
  return new URL(localePath(locale, path), siteOrigin()).href;
}

export function pageMetadata({
  locale,
  title,
  description,
  path = '/',
  robots = { index: true, follow: true },
  type = 'website',
}) {
  const image = new URL('/og.png', siteOrigin()).href;
  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: localePath(locale, path),
      languages: {
        en: localePath('en', path),
        'zh-CN': localePath('zh-CN', path),
      },
    },
    robots,
    openGraph: {
      type,
      siteName: SITE_NAME,
      title,
      description,
      url: absoluteLocaleUrl(locale, path),
      locale: OG_LOCALE[locale] || OG_LOCALE.en,
      alternateLocale: [locale === 'en' ? OG_LOCALE['zh-CN'] : OG_LOCALE.en],
      images: [{ url: image, width: 1200, height: 630, alt: 'Otero' }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image],
    },
  };
}

export function localeAlternates(locale) {
  return {
    canonical: `/${locale}`,
    languages: {
      en: '/en',
      'zh-CN': '/zh-CN',
    },
  };
}
