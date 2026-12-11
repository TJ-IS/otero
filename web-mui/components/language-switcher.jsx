'use client';

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Languages } from 'lucide-react';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import { useTranslation } from 'react-i18next';
import { useLocale } from '@/components/locale-context';
import { LOCALE_COOKIE, normalizeLocale, stripLocale } from '@/lib/locales';

const OPTIONS = [
  { code: 'en', labelKey: 'langEnFull' },
  { code: 'zh-CN', labelKey: 'langZh' },
];

export function LanguageSwitcher({ compact = false }) {
  const { t } = useTranslation('common');
  const locale = useLocale();
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const router = useRouter();
  const [anchor, setAnchor] = useState(null);

  const switchTo = (code) => {
    setAnchor(null);
    if (code === locale) return;
    const rest = stripLocale(pathname);
    const query = searchParams.toString();
    const hash = window.location.hash || '';
    sessionStorage.setItem('otero:scroll-restore', String(window.scrollY));
    document.cookie = `${LOCALE_COOKIE}=${normalizeLocale(code)}; path=/; max-age=31536000; samesite=lax`;
    const next = `/${code}${rest === '/' ? '' : rest}${query ? `?${query}` : ''}${hash}`;
    router.replace(next, { scroll: false });
  };

  return (
    <>
      <Tooltip title={t('language')}>
        <IconButton
          size="small"
          onClick={(event) => setAnchor(event.currentTarget)}
          aria-label={t('language')}
          sx={{ color: 'text.secondary' }}
        >
          <Languages size={17} strokeWidth={1.8} />
          {!compact ? (
            <span className="hidden sm:inline text-[11px] font-medium">
              {locale === 'zh-CN' ? '中' : 'EN'}
            </span>
          ) : null}
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {OPTIONS.map((option) => (
          <MenuItem
            key={option.code}
            selected={locale === option.code}
            onClick={() => switchTo(option.code)}
            sx={{ minWidth: 160, fontSize: 14 }}
          >
            {t(option.labelKey)}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
