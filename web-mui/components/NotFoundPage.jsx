'use client';

import { Action } from '@/components/glass/buttons';
import { EmptyState } from '@/components/glass/data';
import { Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocale } from '@/components/locale-context';
import { Link } from '@/lib/router';

export function NotFoundPage() {
  const { t } = useTranslation('common');
  const locale = useLocale();
  return (
    <div className="page">
      <EmptyState
        className="page-state"
        icon={Compass}
        code="404"
        heading="h1"
        title={t('notFound.title')}
        description={t('notFound.body')}
        action={
          <Action primary asChild>
            <Link href={`/${locale}/library`}>{t('backToLibrary')}</Link>
          </Action>
        }
      />
    </div>
  );
}
