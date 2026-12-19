import { useEffect } from 'react';
import { useScope } from '@/components/scope-provider';
import { scopedHref } from '@/lib/scope';
import { applyPageMeta } from '@/lib/seo';

/**
 * Keep document head in sync with the current SPA route.
 */
export function usePageMeta(meta) {
  const { scope } = useScope();
  const { title, description, canonicalPath, robots, ogType, jsonLd } = meta || {};
  const jsonLdKey = jsonLd == null ? '' : JSON.stringify(jsonLd);

  useEffect(() => {
    applyPageMeta({
      title,
      description,
      canonicalPath: scopedHref(canonicalPath, scope.code),
      robots: scope.code === 'maintenance' ? 'noindex, nofollow' : robots,
      ogType,
      jsonLd: jsonLdKey ? JSON.parse(jsonLdKey) : null,
    });
  }, [title, description, canonicalPath, robots, ogType, jsonLdKey, scope.code]);
}
