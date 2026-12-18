'use client';

import {
  createSearchParams,
  Link as RouterLink,
  useLocation,
  useNavigate as useRouterNavigate,
  useParams as useRouterParams,
  useSearchParams as useRouterSearchParams,
} from 'react-router';
import { forwardRef, useCallback, useMemo } from 'react';
import { useScope } from '@/components/scope-provider';
import { scopedHref } from './scope';
import { useLocale } from '@/components/locale-context';

const ABSOLUTE_OR_EXTERNAL = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i;
const PASSTHROUGH = ['/api', '/.well-known', '/health', '/assets'];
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
    <RouterLink
      ref={ref}
      to={scopedHref(localizeHref(to ?? href, locale), scope.code)}
      prefetch={prefetch === false ? 'none' : prefetch ? 'intent' : undefined}
      {...props}
    />
  );
});

export function usePathname() {
  return useLocation().pathname || '/';
}

export function useRouter() {
  const navigate = useRouterNavigate();
  return useMemo(
    () => ({
      push(to, options = {}) {
        navigate(to, {
          replace: false,
          preventScrollReset: options.scroll === false,
          state: options.state,
        });
      },
      replace(to, options = {}) {
        navigate(to, {
          replace: true,
          preventScrollReset: options.scroll === false,
          state: options.state,
        });
      },
      back() {
        navigate(-1);
      },
      forward() {
        navigate(1);
      },
    }),
    [navigate],
  );
}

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
  const navigate = useRouterNavigate();
  const location = useLocation();
  const pathname = location.pathname || '/';
  const [searchParams] = useRouterSearchParams();
  const { scope } = useScope();
  const setSearchParams = useCallback(
    (next, options = {}) => {
      const current = new URLSearchParams(searchParams);
      const params = createSearchParams(typeof next === 'function' ? next(current) : next);
      params.set('scope', scope.code);
      const query = params.toString();
      const href = `${pathname}${query ? `?${query}` : ''}${location.hash}`;
      navigate(href, {
        replace: options.replace !== false,
        preventScrollReset: options.preventScrollReset ?? options.scroll === false,
        state: options.state,
      });
    },
    [location.hash, navigate, pathname, scope.code, searchParams],
  );
  return useMemo(() => [searchParams, setSearchParams], [searchParams, setSearchParams]);
}

export const useParams = useRouterParams;
