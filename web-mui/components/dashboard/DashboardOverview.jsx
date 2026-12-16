import {
  CoverageBar,
  DataPanel,
  Metric,
  Progress,
  EmptyState,
  ErrorState,
} from '@/components/glass/data';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@/lib/router';
import { FileText, Users, BookMarked, Link2, Paperclip, Hash } from 'lucide-react';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { ITEM_TYPE_LABELS } from '@/lib/items';

import { DoiCoverageVenn } from '@/components/dashboard/DoiCoverageVenn';
import { PageHeader } from '@/components/PageHeader';

function Distribution({ rows }) {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    <dl className="distribution">
      {rows.map((row) => (
        <div key={row.itemType || row.state}>
          <dt>{row.label}</dt>
          <dd>
            <CoverageBar value={(row.count * 100) / Math.max(total, 1)} />
            <span>{row.count.toLocaleString()}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function DashboardOverview() {
  const { t } = useTranslation(['dashboard', 'common']);
  const {
    data: overview,
    error: overviewError,
    loading: overviewLoading,
  } = useAsync(() => api.getStatsOverview(), []);
  const {
    data: itemTypes,
    loading: itemTypesLoading,
    error: typeError,
  } = useAsync(() => api.getStatsItemTypes(), []);
  const {
    data: fulltext,
    loading: fulltextLoading,
    error: fulltextError,
  } = useAsync(() => api.getStatsFulltext(), []);
  const {
    data: coverage,
    loading: coverageLoading,
    error: coverageError,
  } = useAsync(() => api.getStatsDoiCoverage(), []);
  const { data: merkleRoot } = useAsync(() => api.getMerkleRoot(), []);

  const itemTypeData = useMemo(
    () =>
      (itemTypes || []).map((row) => ({
        itemType: row.itemType,
        label: ITEM_TYPE_LABELS[row.itemType] || row.itemType,
        count: row.count,
      })),
    [itemTypes],
  );

  const fulltextData = useMemo(() => {
    if (!fulltext) return [];
    const order = ['done', 'running', 'converting', 'pending', 'submitting', 'idle', 'failed'];
    return order
      .filter((state) => fulltext[state] != null)
      .map((state) => ({
        state,
        label: t(`fulltextState.${state}`),
        count: fulltext[state],
      }));
  }, [fulltext, t]);

  const fulltextDoneRatio =
    overview && fulltext
      ? Math.round(((fulltext.done || 0) / Math.max(1, overview.totalItems)) * 100)
      : null;

  return (
    <div className="page page-stack">
      <PageHeader eyebrow={t('common:nav.dashboard')} title={t('nav.overview')} />
      {overviewLoading && <Progress />}
      {overviewError && (
        <ErrorState message={t('loadFailed', { message: overviewError.message })} />
      )}

      {overview && (
        <div className="stat-grid overview-stats">
          <Metric
            icon={<FileText className="size-4" />}
            label={t('overview.totalItems')}
            value={overview.totalItems}
          />
          <Metric
            icon={<BookMarked className="size-4" />}
            label={t('overview.journalCount')}
            value={overview.journalCount}
          />
          <Metric
            icon={<Users className="size-4" />}
            label={t('overview.totalCreators')}
            value={overview.totalCreators}
          />
          <Metric
            icon={<Link2 className="size-4" />}
            label={t('overview.withDoi')}
            value={overview.withDoi}
            sub={`${Math.round((overview.withDoi / Math.max(1, overview.totalItems)) * 100)}%`}
          />
          <Metric
            icon={<Paperclip className="size-4" />}
            label={t('overview.withFulltext')}
            value={overview.withAttachment}
            sub={
              fulltextDoneRatio != null
                ? t('overview.parseDonePct', { pct: fulltextDoneRatio })
                : undefined
            }
          />
        </div>
      )}

      <DataPanel loading={coverageLoading}>
        <header className="group-heading">
          <h2 className="group-title">{t('overview.coverageTitle')}</h2>
          <div className="group-summary">{t('overview.coverageDesc')}</div>
        </header>
        <div className="group-content">
          {coverageError ? (
            <ErrorState message={coverageError.message} />
          ) : coverage?.configured === false ? (
            <EmptyState title={t('common:scope.noTargets')} />
          ) : !coverage ? (
            <EmptyState className="h-64 py-0" title={t('noData')} />
          ) : (
            <DoiCoverageVenn data={coverage} />
          )}
        </div>
      </DataPanel>

      <div className="grid gap-4 lg:grid-cols-2">
        <DataPanel loading={itemTypesLoading}>
          <header className="group-heading">
            <h2 className="group-title">{t('overview.typeDistTitle')}</h2>
            <div className="group-summary">{t('overview.typeDistDesc')}</div>
          </header>
          <div className="group-content">
            {typeError ? (
              <ErrorState message={typeError.message} />
            ) : itemTypeData.length === 0 ? (
              <EmptyState className="h-64 py-0" title={t('noData')} />
            ) : (
              <Distribution rows={itemTypeData} />
            )}
          </div>
        </DataPanel>

        <DataPanel loading={fulltextLoading}>
          <header className="group-heading">
            <h2 className="group-title">{t('overview.fulltextTitle')}</h2>
            <div className="group-summary">{t('overview.fulltextDesc')}</div>
          </header>
          <div className="group-content">
            {fulltextError ? (
              <ErrorState message={fulltextError.message} />
            ) : fulltextData.length === 0 ? (
              <EmptyState className="h-64 py-0" title={t('noData')} />
            ) : (
              <Distribution rows={fulltextData} />
            )}
          </div>
        </DataPanel>
      </div>
      {merkleRoot?.root && (
        <Link className="hash-link" to="/dashboard/merkle">
          <Hash size={16} />
          {t('nav.merkle')}
          <code>{merkleRoot.root}</code>
          <span>{t('overview.merkleLeaves', { count: merkleRoot.leafCount })}</span>
        </Link>
      )}
    </div>
  );
}
