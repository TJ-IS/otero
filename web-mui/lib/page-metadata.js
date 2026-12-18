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

function robotsContent(robots) {
  if (typeof robots === 'string') return robots;
  const values = [];
  if ('index' in robots) values.push(robots.index ? 'index' : 'noindex');
  if ('follow' in robots) values.push(robots.follow ? 'follow' : 'nofollow');
  return values.join(', ');
}

export function metaTags(options) {
  const meta = pageMetadata(options);
  const image = meta.openGraph.images[0];
  return [
    { title: meta.title.absolute },
    { name: 'description', content: meta.description },
    { name: 'robots', content: robotsContent(meta.robots) },
    { tagName: 'link', rel: 'canonical', href: meta.alternates.canonical },
    {
      tagName: 'link',
      rel: 'alternate',
      hrefLang: 'en',
      href: meta.alternates.languages.en,
    },
    {
      tagName: 'link',
      rel: 'alternate',
      hrefLang: 'zh-CN',
      href: meta.alternates.languages['zh-CN'],
    },
    { property: 'og:type', content: meta.openGraph.type },
    { property: 'og:site_name', content: meta.openGraph.siteName },
    { property: 'og:title', content: meta.openGraph.title },
    { property: 'og:description', content: meta.openGraph.description },
    { property: 'og:url', content: meta.openGraph.url },
    { property: 'og:locale', content: meta.openGraph.locale },
    { property: 'og:locale:alternate', content: meta.openGraph.alternateLocale[0] },
    { property: 'og:image', content: image.url },
    { property: 'og:image:width', content: String(image.width) },
    { property: 'og:image:height', content: String(image.height) },
    { property: 'og:image:alt', content: image.alt },
    { name: 'twitter:card', content: meta.twitter.card },
    { name: 'twitter:title', content: meta.twitter.title },
    { name: 'twitter:description', content: meta.twitter.description },
    { name: 'twitter:image', content: meta.twitter.images[0] },
  ];
}

export function rootMetaTags() {
  return [
    { title: 'Otero | Research Library' },
    {
      name: 'description',
      content: 'Search articles and authors across AIS Basket, UTD24 and FT50 journals.',
    },
    { name: 'application-name', content: SITE_NAME },
    { property: 'og:site_name', content: SITE_NAME },
    { property: 'og:image', content: new URL('/og.png', siteOrigin()).href },
  ];
}
