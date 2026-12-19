import { overlayGlass } from '@/components/glass/materials';
import { Link, useSearchParams } from '@/lib/router';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import { Action } from '@/components/glass/actions';
import { Metric } from '@/components/glass/data';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, X } from 'lucide-react';
import { communityColor } from './graphView';

function formatMetric(value, metric, lng) {
  if (metric === 'betweenness') return `${((Number(value) || 0) * 100).toFixed(1)}%`;
  return Number(value || 0).toLocaleString(lng || 'zh-CN');
}

export function AuthorDetails({ node, neighbors, onClose }) {
  const [params] = useSearchParams();
  const { t, i18n } = useTranslation('dashboard');
  if (!node) return null;
  return (
    <GlassCard
      {...overlayGlass}
      className="graph-detail"
      role="complementary"
      aria-label={node.name}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="graph-detail-kicker">
            <span className="graph-swatch" style={{ background: communityColor(node.community) }} />
            {node.community >= 0
              ? t('authors.communityN', { n: node.community + 1 })
              : t('authors.unconnected')}
          </div>
          <h2 className="graph-detail-title" title={node.name}>
            {node.name}
          </h2>
          <p className="muted mt-1 text-[11px]">{t('authors.metricsNote')}</p>
        </div>
        <Action
          compact
          onClick={onClose}
          title={t('authors.closeDetail')}
          aria-label={t('authors.closeDetail')}
          icon={<X />}
        />
      </div>

      <div className="graph-metrics">
        <Metric label={t('authors.metricPapers')} value={node.paperCount} />
        <Metric label={t('authors.metricDegree')} value={node.metrics?.degree || 0} />
        <Metric label={t('authors.metricStrength')} value={node.metrics?.weightedDegree || 0} />
        <Metric
          label={t('authors.metricBetweenness')}
          value={formatMetric(node.metrics?.betweenness, 'betweenness', i18n.language)}
        />
      </div>

      <div className="mt-3">
        <div className="mb-2 flex items-center justify-between text-[11px]">
          <span className="font-medium">{t('authors.strongestTies')}</span>
          <span className="muted">k-core {node.metrics?.core || 0}</span>
        </div>
        {neighbors.length ? (
          <ol className="graph-links">
            {neighbors.slice(0, 5).map((entry) => (
              <li key={entry.node.id}>
                <Link
                  className="graph-link text-left"
                  to={`/authors/${entry.node.id}?${params}`}
                  prefetch={false}
                  title={entry.node.name}
                >
                  {entry.node.name}
                </Link>
                <span className="graph-link-meta">
                  {t('authors.nPapersUnit', { count: entry.weight })}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted text-[11px]">{t('authors.noTies')}</p>
        )}
      </div>

      <Action asChild className="mt-4 w-full">
        <Link to={`/authors/${node.id}?${params}`}>
          {t('authors.viewAuthorPapers')}
          <ArrowUpRight className="size-4" />
        </Link>
      </Action>
    </GlassCard>
  );
}
