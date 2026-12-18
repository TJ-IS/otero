import { RouteError } from '@/components/RouteError';

export function loader() {
  throw new Response('Not Found', { status: 404 });
}

export const ErrorBoundary = RouteError;
