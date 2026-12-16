'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Languages } from 'lucide-react';
import { OptionsMenu } from './glass/buttons';
import { useTranslation } from 'react-i18next';
import { useLocale } from '@/components/locale-context';
import { workspaceScroller } from './browse-history';
import { LOCALE_COOKIE, normalizeLocale, stripLocale } from '@/lib/locales';

const OPTIONS = [
  { code: 'en', labelKey: 'langEnFull' },
  { code: 'zh-CN', labelKey: 'langZh' },
];

export function LanguageSwitcher({ locked }) {
  const { t } = useTranslation('common');
  const locale = useLocale();
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const router = useRouter();

  const switchTo = (code) => {
    if (code === locale) return;
    const rest = stripLocale(pathname);
    const query = searchParams.toString();
    const hash = window.location.hash || '';
    sessionStorage.setItem('otero:scroll-restore', String(workspaceScroller().scrollTop));
    document.cookie = `${LOCALE_COOKIE}=${normalizeLocale(code)}; path=/; max-age=31536000; samesite=lax`;
    const next = `/${code}${rest === '/' ? '' : rest}${query ? `?${query}` : ''}${hash}`;
    router.replace(next, { scroll: false });
  };

  return (
    <OptionsMenu
      label={t('language')}
      icon={<Languages size={18} />}
      items={OPTIONS.map((option) => ({
        label: t(option.labelKey),
        disabled: locked,
        checked: locale === option.code,
        onSelect: () => switchTo(option.code),
      }))}
    />
  );
}
