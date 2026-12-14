import { Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { copyText } from '@/lib/clipboard';
import { GlassButtonGroupItem } from '../liquid-glass/glass-button-group';
import { toast } from '../liquid-glass/glass-toast';

export function AccountAddress({ address }) {
  const { t } = useTranslation('common');
  if (!address) return '—';
  async function copy() {
    try {
      await copyText(address);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }
  return (
    <GlassButtonGroupItem
      data-inline-action=""
      className="account-address"
      onClick={copy}
      title={address}
      aria-label={`${t('copyAddress')} ${address}`}
    >
      <code>{address.length > 23 ? `${address.slice(0, 10)}…${address.slice(-8)}` : address}</code>
      <Copy />
    </GlassButtonGroupItem>
  );
}

export function Timestamp({ value }) {
  const { i18n } = useTranslation();
  if (!value) return '—';
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
  if (Number.isNaN(date.getTime())) return value;
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString(i18n.language)}>
      {date.toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })}
    </time>
  );
}
