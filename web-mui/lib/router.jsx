'use client';

import NextLink from 'next/link';
import {
  useParams as useNextParams,
  usePathname as useNextPathname,
  useRouter,
  useSearchParams as useNextSearchParams,
} from 'next/navigation';
import { forwardRef, useCallback, useMemo } from 'react';
import { useScope } from '@/components/scope-provider';
import { scopedHref } from './scope';
import { useLocale } from '@/components/locale-context';

const ABSOLUTE_OR_EXTERNAL = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i;
const PASSTHROUGH = ['/api', '/.well-known', '/health', '/_next'];
const LOCALE_PREFIX = /^\/(en|zh-CN)(?=\/|$)/;

function localizeHref(href, locale) {
  if (href == null) return href;
  const value = String(href);
  if (!value || ABSOLUTE_OR_EXTERNAL.test(value) || value.startsWith('/workbench')) return value;
  if (PASSTHROUGH.some((prefix) => value === prefix || value.startsWith(`${prefix}/`)))
    return value;
  if (LOCALE_PREFIX.test(value)) return value;
  return value === '/' ? `/${locale}` : `/${locale}${value.startsWith('/') ? value : `/${value}`}`;
}

export const Link = forwardRef(function Link(
  { to, href, locale: explicitLocale, prefetch, ...props },
  ref,
) {
  const contextLocale = useLocale();
  const { scope } = useScope();
  const locale = explicitLocale || contextLocale;
  return (
    <NextLink
      ref={ref}
      href={scopedHref(localizeHref(to ?? href, locale), scope.code)}
      prefetch={prefetch}
      {...props}
    />
  );
});

export function useNavigate() {
  const router = useRouter();
  const locale = useLocale();
  const { scope } = useScope();
  return useCallback(
    (target, options = {}) => {
      if (typeof target === 'number') {
        if (target < 0) router.back();
        else router.forward();
        return;
      }
      const href = scopedHref(localizeHref(target, locale), scope.code);
      if (options.replace) router.replace(href, { scroll: options.scroll !== false });
      else router.push(href, { scroll: options.scroll !== false });
    },
    [locale, router, scope.code],
  );
}

export function useSearchParams() {
  const router = useRouter();
  const pathname = useNextPathname() || '/';
  const searchParams = useNextSearchParams();
  const { scope } = useScope();
  const setSearchParams = useCallback(
    (next, options = {}) => {
      const params = new URLSearchParams(next);
      params.set('scope', scope.code);
      const query = params.toString();
      const href = query ? `${pathname}?${query}` : pathname;
      if (options.replace === false) router.push(href, { scroll: false });
      else router.replace(href, { scroll: false });
    },
    [pathname, router, scope.code],
  );
  return useMemo(() => [searchParams, setSearchParams], [searchParams, setSearchParams]);
}

export const useParams = useNextParams;
