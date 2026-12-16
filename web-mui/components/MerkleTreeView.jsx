import { DataPanel, Progress, EmptyState, Notice, ErrorState } from '@/components/glass/data';
import { Action, QueryField } from '@/components/glass/actions';
import { copyText } from '@/lib/clipboard';
import { toast } from '@/components/liquid-glass/glass-toast';
import { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { verifyDoiProofPath } from '@/lib/merkle';
import { PageHeader } from '@/components/PageHeader';
import {
  GitBranch,
  RefreshCw,
  Copy,
  ShieldX,
  Hash,
  ArrowRight,
  Check,
  X,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

export function MerkleTreeView() {
  const { t } = useTranslation(['dashboard', 'common']);
  const { canEdit } = useAuth();
  const {
    data: rootInfo,
    refresh: refreshRoot,
    error: rootError,
    loading: rootLoading,
  } = useAsync((signal) => api.getMerkleRoot({ signal }), []);
  const [issue, setIssue] = useState('');
  const [rebuilding, setRebuilding] = useState(false);
  const [doiInput, setDoiInput] = useState('');
  const [result, setResult] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [clientVerification, setClientVerification] = useState(null);

  const handleVerify = useCallback(async () => {
    const doi = doiInput
      .trim()
      .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
      .toLowerCase();
    setIssue('');
    if (!doi || verifying) return;
    setResult(null);

    setVerifying(true);
    setClientVerification(null);
    try {
      const res = await api.checkMerkleExists(doi);
      if (res.exists && (!Array.isArray(res.proof?.path) || !Array.isArray(res.proof?.siblings)))
        throw new Error(t('merkle.failed'));
      setResult(res);

      if (res.exists && res.proof?.path) {
        const verification = await verifyDoiProofPath(doi, res.proof);
        setClientVerification({
          ...verification,
          rootVerified: verification.rootVerified && res.proof.root === res.root,
        });
        if (rootInfo?.root !== res.root) refreshRoot();
      }
    } catch (err) {
      setResult(null);
      setIssue(t('merkle.queryFailed', { message: err.message }));
    } finally {
      setVerifying(false);
    }
  }, [doiInput, t, verifying, rootInfo, refreshRoot]);

  const copyRoot = async () => {
    try {
      await copyText(rootInfo.root);
      toast.success(t('common:copied'));
    } catch {
      toast.error(t('common:copyFailed'));
    }
  };

  const handleRebuild = async () => {
    if (!canEdit) {
      toast.error(t('common:connectWhitelistFirst'));
      return;
    }
    try {
      setRebuilding(true);
      setResult(null);
      setIssue('');
      setClientVerification(null);
      await api.rebuildMerkleTree();
      refreshRoot();
      toast.success(t('merkle.rebuilt'));
    } catch (err) {
      toast.error(t('merkle.rebuildFailed', { message: err.message }));
    } finally {
      setRebuilding(false);
    }
  };

  function changeQuery(value) {
    setDoiInput(value);
    setResult(null);
    setClientVerification(null);
    setIssue('');
  }

  return (
    <div className="page page-stack relative flex flex-col overflow-hidden">
      <PageHeader
        title={t('nav.merkle')}
        actions={
          canEdit && (
            <Action
              size="sm"
              onClick={handleRebuild}
              disabled={rebuilding || verifying}
              loading={rebuilding}
            >
              <RefreshCw />
              {t('merkle.rebuildTitle')}
            </Action>
          )
        }
      />
      <DataPanel>
        <form
          className="toolbar doi-filter"
          onSubmit={(event) => {
            event.preventDefault();
            handleVerify();
          }}
        >
          <div className="relative flex min-w-[180px] flex-1 items-center">
            <QueryField
              type="search"
              aria-label={t('merkle.doiPlaceholder')}
              placeholder={t('merkle.doiPlaceholder')}
              mobilePlaceholder="DOI"
              value={doiInput}
              onValueChange={changeQuery}
              disabled={verifying}
              autoFocus
            />
          </div>

          <Action
            primary
            type="submit"
            disabled={!doiInput.trim() || rebuilding || verifying}
            loading={verifying}
          >
            {t('merkle.verify')}
          </Action>
        </form>
        {issue && <Notice tone="error">{issue}</Notice>}
        {rootError && <ErrorState message={rootError.message} onRetry={refreshRoot} />}
        {rootLoading && <Progress />}
        {rootInfo && !rootInfo.root && <Notice>{t('merkle.emptyTree')}</Notice>}
        {rootInfo?.root && (
          <div className="hash-link">
            <Hash size={16} />
            <code title={rootInfo.root}>{rootInfo.root}</code>
            <span>{t('overview.merkleLeaves', { count: rootInfo.leafCount })}</span>
            <Action compact title={t('merkle.copyRoot')} onClick={copyRoot}>
              <Copy />
            </Action>
          </div>
        )}
      </DataPanel>

      {/* Results */}
      <div className="min-h-0 flex-1 overflow-auto py-4">
        <div className="mx-auto max-w-2xl">
          {!result && !verifying && (
            <EmptyState
              icon={GitBranch}
              title={t('merkle.emptyHint')}
              description={t('merkle.emptyHint2')}
            />
          )}

          {verifying && <Progress label={t('merkle.querying')} />}

          {result && !result.exists && (
            <EmptyState
              error
              icon={ShieldX}
              title={t('merkle.notInDb')}
              description={<code>{result.doi}</code>}
            />
          )}

          {result && result.exists && result.proof && (
            <ProofResult
              doi={result.doi}
              proof={result.proof}
              clientVerification={clientVerification}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function ProofResult({ doi, proof, clientVerification }) {
  const { t } = useTranslation('dashboard');
  const allStepsVerified = clientVerification?.steps.every((s) => s.verified) ?? false;
  const rootVerified = clientVerification?.rootVerified ?? false;
  const fullyVerified = allStepsVerified && rootVerified;

  return (
    <div className="space-y-3">
      {/* Summary block */}
      <DataPanel className="proof-summary" data-verified={fullyVerified || undefined}>
        <div className="proof-summary-head">
          <div className="proof-summary-icon">
            {fullyVerified ? <CheckCircle2 className="size-4" /> : <ShieldX className="size-4" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="proof-summary-title truncate">
              {clientVerification
                ? t(fullyVerified ? 'merkle.verified' : 'merkle.failed')
                : t('merkle.verifying')}
            </p>
            <p className="proof-summary-meta">
              {t('merkle.pathSteps', { count: proof.siblings.length })}
            </p>
          </div>
        </div>
        <div className="proof-meta">
          <div className="proof-meta-row">
            <span className="proof-meta-label">DOI</span>
            <code className="proof-code">{doi}</code>
          </div>
          <div className="proof-meta-row">
            <span className="proof-meta-label">Leaf Hash</span>
            <code className="proof-code">{proof.leafHash}</code>
          </div>
          <div className="proof-meta-row">
            <span className="proof-meta-label">Merkle Root</span>
            <code className="proof-code">{proof.root}</code>
          </div>
        </div>
      </DataPanel>

      {/* Verification status */}
      {clientVerification && (
        <Notice tone={fullyVerified ? 'success' : 'error'}>
          <strong>{t('merkle.clientVerify')}</strong>
          <ul className="mt-2 space-y-1">
            <li className="flex items-center gap-2">
              <StepStatus verified={allStepsVerified} />
              {t('merkle.stepHash', {
                status: allStepsVerified ? t('merkle.stepsMatch') : t('merkle.stepsMismatch'),
              })}
              <span className="text-xs">
                {t('merkle.stepsCount', { count: clientVerification.steps.length })}
              </span>
            </li>
            <li className="flex items-center gap-2">
              <StepStatus verified={rootVerified} />
              {t('merkle.rootEquals', {
                status: rootVerified ? t('merkle.rootMatch') : t('merkle.rootMismatch'),
              })}
            </li>
          </ul>
        </Notice>
      )}

      {/* Step-by-step path */}
      <div className="proof-path">
        <h2 className="proof-path-title">
          <Hash className="size-4" />
          {t('merkle.proofPath')}
        </h2>

        <div className="space-y-1">
          <PathStep label="Leaf" subtitle="hash(DOI)" hash={proof.leafHash} highlight />

          <PathConnector />

          {proof.path.map((step, i) => (
            <div key={i}>
              <PathStep
                label={`Step ${step.step + 1}`}
                subtitle={
                  step.siblingSide === 'left'
                    ? 'hash(sibling + current)'
                    : 'hash(current + sibling)'
                }
                hash={step.outputHash}
                siblingHash={step.siblingHash}
                siblingSide={step.siblingSide}
                clientVerified={clientVerification?.steps[i]?.verified}
              />
              {i < proof.path.length - 1 && <PathConnector />}
            </div>
          ))}

          <PathConnector />

          <PathStep
            label="Root"
            subtitle="Merkle Root"
            hash={proof.root}
            highlight
            isRoot
            clientVerified={rootVerified}
          />
        </div>
      </div>
    </div>
  );
}

function StepStatus({ verified }) {
  return verified ? (
    <Check className="size-3.5 text-[var(--green)]" />
  ) : (
    <X className="size-3.5 text-[var(--red)]" />
  );
}

function PathStep({ label, subtitle, hash, highlight, siblingHash, siblingSide, clientVerified }) {
  const { t } = useTranslation('dashboard');
  return (
    <DataPanel
      className="proof-step"
      data-terminal={highlight || undefined}
      material={highlight ? 'tinted' : 'clear'}
    >
      <div className="proof-step-head">
        <div className="proof-step-label">
          <span>{label}</span>
          {clientVerified !== undefined && <StepStatus verified={clientVerified} />}
        </div>
        <span className="proof-step-subtitle">{subtitle}</span>
      </div>
      <code className="proof-code mt-1.5 block break-all">{hash}</code>
      {siblingHash && (
        <div className="proof-sibling">
          <div className="flex items-center gap-1.5">
            <span className={`proof-side ${siblingSide === 'right' ? 'proof-side--right' : ''}`}>
              {siblingSide === 'left' ? t('merkle.leftSibling') : t('merkle.rightSibling')}
            </span>
          </div>
          <code className="muted mt-1 block break-all font-mono text-[10.5px]">{siblingHash}</code>
        </div>
      )}
    </DataPanel>
  );
}

function PathConnector() {
  return (
    <div className="proof-connector">
      <ArrowRight className="size-3 rotate-90" />
    </div>
  );
}
