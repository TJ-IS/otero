import { Action } from '@/components/glass/actions';
import { Link, useSearchParams } from '@/lib/router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import { AuthorAnalyticsPanel } from '@/components/dashboard/AuthorAnalyticsPanel';
import { PageHeader } from '@/components/PageHeader';

export function DashboardAuthorStats() {
  const [params] = useSearchParams();
  const { t } = useTranslation('dashboard');

  return (
    <div>
      <div className="page pb-0">
        <PageHeader
          title={t('authors.statsTitle')}
          actions={
            <Action type="button" size="sm" asChild>
              <Link to={`/dashboard/authors?${params}`}>
                <ArrowLeft className="size-4" />
                {t('authors.backToGraph')}
              </Link>
            </Action>
          }
        />
      </div>
      <AuthorAnalyticsPanel />
    </div>
  );
}
