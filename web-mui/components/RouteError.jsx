'use client';

import { EmptyState } from '@/components/glass/data';
import { useTranslation } from 'react-i18next';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { CircleAlert } from 'lucide-react';
import { NotFoundPage } from './NotFoundPage';

export function RouteError() {
  const error = useRouteError();
  const { t } = useTranslation('common');
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  const description =
    isRouteErrorResponse(error) && error.data
      ? String(error.data)
      : error instanceof Error
        ? error.message
        : t('notFound.body');
  return (
    <div className="page">
      <EmptyState
        className="page-state"
        icon={CircleAlert}
        heading="h1"
        title={t('unknownError')}
        description={description}
      />
    </div>
  );
}
