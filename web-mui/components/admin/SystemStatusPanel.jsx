import { DataPanel, Metric, Status, Progress, ErrorState, Notice } from '@/components/glass/data';
import { Action } from '@/components/glass/actions';
import { useTranslation } from 'react-i18next';
import {
  Database,
  HardDrive,
  Server,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Cpu,
  FileText,
  Paperclip,
} from 'lucide-react';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { Timestamp } from './RecordFields';
import { PageHeader } from '@/components/PageHeader';

function StatusBadge({ status }) {
  const { t } = useTranslation('admin');
  const map = {
    connected: {
      label: t('status.connState.connected'),
      variant: 'success',
      icon: CheckCircle2,
    },
    not_configured: {
      label: t('status.connState.not_configured'),
      variant: 'secondary',
      icon: HardDrive,
    },
    bucket_not_found: {
      label: t('status.connState.bucket_not_found'),
      variant: 'warning',
      icon: AlertCircle,
    },
    error: {
      label: t('status.connState.error'),
      variant: 'destructive',
      icon: XCircle,
    },
  };
  const s = map[status] || (status === 'disabled' ? map.not_configured : map.error);
  const Icon = s.icon;
  return (
    <Status variant={s.variant}>
      <Icon className="size-3" /> {s.label}
    </Status>
  );
}

function Row({ label, value, mono }) {
  if (value == null || value === '') return null;
  return (
    <div className="proof-meta-row py-1.5">
      <span className="proof-meta-label">{label}</span>
      <span className={`min-w-0 break-all text-right ${mono ? 'font-mono text-[11px]' : ''}`}>
        {value ?? '—'}
      </span>
    </div>
  );
}

function formatUptime(sec, t) {
  if (sec == null) return '—';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return [
    d && t('status.uptimeDays', { n: d }),
    h && t('status.uptimeHours', { n: h }),
    t('status.uptimeMinutes', { n: m }),
  ]
    .filter(Boolean)
    .join(' ');
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024,
    sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${Math.round((bytes / Math.pow(k, i)) * 100) / 100} ${sizes[i]}`;
}

export function SystemStatusPanel() {
  const { t, i18n } = useTranslation(['admin', 'common']);
  const { data, error, loading, refresh } = useAsync(
    (signal) => api.getAdminStatus({ signal }),
    [],
  );

  if (loading && !data) {
    return (
      <div className="page page-stack">
        <PageHeader title={t('status.title')} />
        <Progress label={t('status.loadingAria')} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="page py-8">
        <ErrorState
          message={t('status.loadFailed', { message: error.message })}
          onRetry={refresh}
        />
      </div>
    );
  }

  const pg = data?.postgres;
  const r2 = data?.r2;
  const stats = data?.statistics;
  const sys = data?.config;

  return (
    <div className="page page-stack">
      <PageHeader
        eyebrow={t('common:nav.admin')}
        title={t('status.title')}
        actions={
          <Action size="sm" onClick={refresh} disabled={loading}>
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />{' '}
            {t('status.refresh')}
          </Action>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {/* PostgreSQL */}
        <DataPanel>
          <header className="group-heading">
            <div className="flex items-center justify-between">
              <h2 className="group-title flex items-center gap-2">
                <Database className="inline-icon size-4" /> PostgreSQL
              </h2>
              <StatusBadge status={pg?.status} />
            </div>
            <div className="group-summary">{t('status.pgDesc')}</div>
          </header>
          <div className="group-content divide-y">
            {pg?.status === 'connected' ? (
              <>
                <Row label={t('status.connUrl')} value={pg.connection?.url} mono />
                <Row label={t('status.database')} value={pg.database?.name} />
                <Row label={t('status.dbSize')} value={pg.database?.size} />
                <Row label={t('status.schemaVersion')} value={pg.database?.schemaVersion} />
                <Row
                  label={t('status.serverTime')}
                  value={pg.server?.serverTime && <Timestamp value={pg.server.serverTime} />}
                />
                <Row
                  label={t('status.connections')}
                  value={
                    pg.connections &&
                    t('status.connectionsValue', {
                      active: pg.connections.active_connections,
                      idle: pg.connections.idle_connections,
                      total: pg.connections.total_connections,
                    })
                  }
                />
                <Row
                  label={t('status.pool')}
                  value={
                    pg.connection?.poolStats &&
                    t('status.poolValue', {
                      total: pg.connection.poolStats.totalCount,
                      idle: pg.connection.poolStats.idleCount,
                      waiting: pg.connection.poolStats.waitingCount,
                    })
                  }
                />
                <Row
                  label={t('status.version')}
                  value={pg.server?.version?.split(' ').slice(0, 2).join(' ')}
                  mono
                />
              </>
            ) : (
              <Notice tone="error">
                {pg?.error || t('status.cannotConnect')}
                <div className="muted mt-1 font-mono text-[11px]">{pg?.connection?.url}</div>
              </Notice>
            )}
          </div>
        </DataPanel>

        {/* R2 */}
        <DataPanel>
          <header className="group-heading">
            <div className="flex items-center justify-between">
              <h2 className="group-title flex items-center gap-2">
                <HardDrive className="inline-icon size-4" /> Cloudflare R2
              </h2>
              <StatusBadge status={r2?.status} />
            </div>
            <div className="group-summary">
              {r2?.storageType === 's3' ? t('status.r2S3') : t('status.r2Local')}
            </div>
          </header>
          <div className="group-content divide-y">
            {r2?.storageType === 's3' ? (
              r2.status === 'error' ? (
                <Notice tone="error">
                  {r2.error}
                  {r2.errorCode && (
                    <span className="ml-1 font-mono text-[11px]">({r2.errorCode})</span>
                  )}
                  <div className="muted mt-1 font-mono text-[11px]">{r2.endpoint?.url}</div>
                </Notice>
              ) : (
                <>
                  <Row label={t('status.endpoint')} value={r2.endpoint?.url} mono />
                  <Row
                    label={t('status.portSsl')}
                    value={`${r2.endpoint?.port} / ${r2.endpoint?.useSSL ? t('common:yes') : t('common:no')}`}
                  />
                  <Row label="Region" value={r2.endpoint?.region} />
                  <Row label={t('status.bucket')} value={r2.bucket?.name} mono />
                  <Row
                    label={t('status.bucketStatus')}
                    value={r2.bucket?.exists ? t('status.bucketExists') : t('status.bucketMissing')}
                  />
                  <Row
                    label={t('status.bucketAccess')}
                    value={r2.bucket?.exists ? t('status.accessOk') : t('status.accessBad')}
                  />
                  <Row label="Access Key" value={r2.credentials?.accessKey} mono />
                  <Row
                    label={t('status.secretKey')}
                    value={
                      r2.credentials?.secretKeySet
                        ? t('status.configured')
                        : t('status.notConfigured')
                    }
                  />
                </>
              )
            ) : (
              <>
                <Row label={t('status.mode')} value={t('status.r2Local')} />
                <Row label={t('status.path')} value={r2?.localPath} mono />
              </>
            )}
          </div>
        </DataPanel>
      </div>

      {/* Data + runtime */}
      <div className="stat-grid runtime-stats">
        {stats?.items?.active_items != null && (
          <Metric
            icon={<FileText className="size-4" />}
            label={t('status.activeItems')}
            value={stats?.items?.active_items ?? '—'}
            sub={t('status.deletedItems', { count: stats?.items?.deleted_items ?? 0 })}
          />
        )}
        {stats?.attachments?.total_attachments != null && (
          <Metric
            icon={<Paperclip className="size-4" />}
            label={t('status.attachments')}
            value={stats?.attachments?.total_attachments ?? '—'}
          />
        )}
        {sys?.nodeVersion && (
          <Metric
            icon={<Cpu className="size-4" />}
            label={t('status.runtime')}
            value={sys?.nodeVersion}
            sub={sys?.platform}
          />
        )}
        {sys?.uptime != null && (
          <Metric
            icon={<Server className="size-4" />}
            label={t('status.uptime')}
            value={formatUptime(sys?.uptime, t)}
            sub={sys?.memory && t('status.memory', { size: formatBytes(sys.memory.rss) })}
          />
        )}
      </div>

      {/* Table sizes */}
      {pg?.tables?.length > 0 && (
        <DataPanel>
          <header className="group-heading">
            <h2 className="group-title">{t('status.tableSpace')}</h2>
          </header>
          <div className="group-content">
            <div className="divide-y text-sm">
              {pg.tables.map((tbl) => (
                <div key={tbl.tablename} className="flex items-center justify-between py-1.5">
                  <span className="font-mono text-xs">{tbl.tablename}</span>
                  <Status variant="secondary" className="font-mono text-xs">
                    {tbl.size}
                  </Status>
                </div>
              ))}
            </div>
          </div>
        </DataPanel>
      )}

      <p className="muted text-center text-[11.5px]">
        {t('status.collectedAt', {
          time:
            data?.timestamp &&
            new Date(data.timestamp).toLocaleString(i18n.language, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
        })}
      </p>
    </div>
  );
}
