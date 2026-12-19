import { DataPanel, Progress, EmptyState, Notice, ErrorState } from '@/components/glass/data';
import { Action, QueryField } from '@/components/glass/actions';
import { copyText } from '@/lib/clipboard';
import { toast } from '@/components/liquid-glass/glass-toast';
import { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/api/client';
import { verifyDoiProofPath } from '@/lib/merkle';
import { AnalysisHeader, Disclosure } from './dashboard/workspace';
import { OptionsMenu } from './glass/buttons';
import {
  GitBranch,
  RefreshCw,
  Copy,
  ShieldX,
  Hash,
  Ellipsis,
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
    <div className="analysis merkle-view">
      <AnalysisHeader title={t('nav.merkle')}>
        {canEdit && (
          <OptionsMenu
            label={t('common:moreActions')}
            icon={<Ellipsis />}
            items={[
              {
                label: t('merkle.rebuildTitle'),
                icon: <RefreshCw />,
                disabled: rebuilding || verifying,
                onSelect: handleRebuild,
              },
            ]}
          />
        )}
      </AnalysisHeader>
      <h2>{t('merkle.verify')}</h2>
      {rebuilding && <Progress label={t('merkle.rebuildTitle')} />}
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
            <CopyValue value={rootInfo.root} label={t('merkle.copyRoot')} />
            <span>{t('overview.merkleLeaves', { count: rootInfo.leafCount })}</span>
          </div>
        )}
      </DataPanel>

      <div className="analysis-section">
        <div className="proof-results">
          {!result && !issue && !verifying && (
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

function CopyValue({ value, label }) {
  const { t } = useTranslation('common');
  async function copy() {
    try {
      await copyText(value);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }
  return (
    <span className="proof-value">
      <code className="proof-code">{value}</code>
      <Action compact title={label} onClick={copy}>
        <Copy />
      </Action>
    </span>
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
            <p className="proof-summary-title">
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
            <CopyValue value={doi} label={t('merkle.copyValue')} />
          </div>
          <div className="proof-meta-row">
            <span className="proof-meta-label">{t('merkle.leaf')}</span>
            <CopyValue value={proof.leafHash} label={t('merkle.copyValue')} />
          </div>
          <div className="proof-meta-row">
            <span className="proof-meta-label">{t('merkle.root')}</span>
            <CopyValue value={proof.root} label={t('merkle.copyValue')} />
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

      <Disclosure title={t('merkle.proofPath')}>
        <ol>
          <PathStep label={t('merkle.leaf')} subtitle="hash(DOI)" hash={proof.leafHash} />
          {proof.path.map((step, i) => (
            <PathStep
              key={i}
              label={t('merkle.step', { number: step.step + 1 })}
              subtitle={
                step.siblingSide === 'left' ? 'hash(sibling + current)' : 'hash(current + sibling)'
              }
              hash={step.outputHash}
              siblingHash={step.siblingHash}
              siblingSide={step.siblingSide}
              clientVerified={clientVerification?.steps[i]?.verified}
            />
          ))}
          <PathStep label={t('merkle.root')} hash={proof.root} clientVerified={rootVerified} />
        </ol>
      </Disclosure>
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

function PathStep({ label, subtitle, hash, siblingHash, siblingSide, clientVerified }) {
  const { t } = useTranslation('dashboard');
  return (
    <li className="proof-step">
      <div className="proof-step-head">
        <div className="proof-step-label">
          <span>{label}</span>
          {clientVerified !== undefined && <StepStatus verified={clientVerified} />}
        </div>
        <span className="proof-step-subtitle">{subtitle}</span>
      </div>
      <CopyValue value={hash} label={t('merkle.copyValue')} />
      {siblingHash && (
        <div className="proof-sibling">
          <div className="flex items-center gap-1.5">
            <span className={`proof-side ${siblingSide === 'right' ? 'proof-side--right' : ''}`}>
              {siblingSide === 'left' ? t('merkle.leftSibling') : t('merkle.rightSibling')}
            </span>
          </div>
          <CopyValue value={siblingHash} label={t('merkle.copyValue')} />
        </div>
      )}
    </li>
  );
}
