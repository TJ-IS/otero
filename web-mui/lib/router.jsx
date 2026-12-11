'use client';

import NextLink from 'next/link';
import {
  useParams as useNextParams,
  usePathname as useNextPathname,
  useRouter,
  useSearchParams as useNextSearchParams,
} from 'next/navigation';
import { forwardRef, useCallback, useMemo } from 'react';
import { useLocale } from '@/components/locale-context';
import { stripLocale } from '@/lib/locales';

const ABSOLUTE_OR_EXTERNAL = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i;
const PASSTHROUGH = ['/api', '/.well-known', '/health', '/_next'];
const LOCALE_PREFIX = /^\/(en|zh-CN)(?=\/|$)/;

export function localizeHref(href, locale) {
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
  const locale = explicitLocale || contextLocale;
  return (
    <NextLink ref={ref} href={localizeHref(to ?? href, locale)} prefetch={prefetch} {...props} />
  );
});

export function NavLink({ to, href, end = false, className, children, ...props }) {
  const pathname = useNextPathname() || '/';
  const target = stripLocale(to ?? href ?? '/');
  const current = stripLocale(pathname);
  const active = end
    ? current === target
    : current === target || current.startsWith(`${target.replace(/\/$/, '')}/`);
  const resolvedClassName =
    typeof className === 'function' ? className({ isActive: active }) : className;
  return (
    <Link
      to={to ?? href}
      className={resolvedClassName}
      aria-current={active ? 'page' : undefined}
      {...props}
    >
      {children}
    </Link>
  );
}

export function useLocation() {
  const pathname = useNextPathname() || '/';
  const searchParams = useNextSearchParams();
  const search = searchParams.toString();
  return {
    pathname: stripLocale(pathname),
    search: search ? `?${search}` : '',
    hash: typeof window === 'undefined' ? '' : window.location.hash,
  };
}

export function useNavigate() {
  const router = useRouter();
  const locale = useLocale();
  return useCallback(
    (target, options = {}) => {
      if (typeof target === 'number') {
        if (target < 0) router.back();
        else router.forward();
        return;
      }
      const href = localizeHref(target, locale);
      if (options.replace) router.replace(href, { scroll: options.scroll !== false });
      else router.push(href, { scroll: options.scroll !== false });
    },
    [locale, router],
  );
}

export function useSearchParams() {
  const router = useRouter();
  const pathname = useNextPathname() || '/';
  const searchParams = useNextSearchParams();
  const setSearchParams = useCallback(
    (next, options = {}) => {
      const params = new URLSearchParams(next);
      const query = params.toString();
      const href = query ? `${pathname}?${query}` : pathname;
      if (options.replace === false) router.push(href, { scroll: false });
      else router.replace(href, { scroll: false });
    },
    [pathname, router],
  );
  return useMemo(() => [searchParams, setSearchParams], [searchParams, setSearchParams]);
}

export const useParams = useNextParams;
export { useRouter };
