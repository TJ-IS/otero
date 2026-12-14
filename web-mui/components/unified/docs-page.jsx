'use client';

import { EmptyState } from '@/components/glass/data';
import { OpenApiDocsPage } from '@/components/OpenApiDocsPage';
import { AgentsMdPage } from '@/components/AgentsMdPage';
import { FileQuestion } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function DocsPage({ path = [] }) {
  const { t } = useTranslation('common');
  const route = path.join('/');
  if (route === 'api' || route === '') return <OpenApiDocsPage />;
  if (route === 'agents') return <AgentsMdPage />;
  return (
    <div className="page">
      <EmptyState
        className="page-state"
        icon={FileQuestion}
        title={t('notFound.title')}
        description={t('notFound.body')}
      />
    </div>
  );
}
