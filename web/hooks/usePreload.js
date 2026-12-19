import { preload } from 'react-dom';
import { useRouteLoaderData } from 'react-router';
import { scopedRequest } from '@/api/client';
import { useScope } from '@/components/scope-provider';

// Only hint the initial document. Client navigation can already have a cached
// result, a restored list, or a different account.
export function usePreload(path, resourceScope) {
  const { scope } = useScope();
  const { privateShell } = useRouteLoaderData('root');
  if (import.meta.env.SSR && path && !privateShell) {
    preload(scopedRequest(path, resourceScope || scope.code), {
      as: 'fetch',
      crossOrigin: 'anonymous',
    });
  }
}
