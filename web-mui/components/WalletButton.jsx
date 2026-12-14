'use client';
import { copyText } from '@/lib/clipboard';
import { Wallet, LogOut, Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from './liquid-glass/glass-toast';
import { Action, OptionsMenu } from './glass/actions';
import { useAuth } from '@/contexts/AuthContext';

export function WalletButton({ locked }) {
  const { t } = useTranslation('common');
  const { address, canEdit, connecting, login, logout } = useAuth();
  if (!address)
    return (
      <Action
        className="wallet"
        icon={<Wallet />}
        iconPosition="start"
        aria-label={t('connectWallet')}
        disabled={connecting}
        onClick={() => login().catch((error) => toast.error(error.message))}
      >
        <span className="wallet-label">{t(connecting ? 'connecting' : 'connectWallet')}</span>
      </Action>
    );
  const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
  return (
    <OptionsMenu
      label={t('walletMenu')}
      icon={<Wallet size={18} />}
      className="wallet"
      items={[
        { label: canEdit ? `${short} · ${t('editAllowed')}` : short, disabled: true },
        'separator',
        {
          label: t('copyAddress'),
          icon: <Copy size={16} />,
          onSelect: async () => {
            try {
              await copyText(address);
              toast.success(t('copied'));
            } catch {
              toast.error(t('copyFailed'));
            }
          },
        },
        {
          label: t('disconnectWallet'),
          icon: <LogOut size={16} />,
          disabled: locked,
          destructive: true,
          onSelect: logout,
        },
      ]}
    >
      <span className="wallet-label">{short}</span>
    </OptionsMenu>
  );
}
