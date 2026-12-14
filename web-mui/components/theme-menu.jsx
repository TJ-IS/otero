'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { OptionsMenu } from './glass/actions';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '@/components/theme-provider';

const OPTIONS = [
  { value: 'system', labelKey: 'themeSystem', icon: Monitor },
  { value: 'light', labelKey: 'themeLight', icon: Sun },
  { value: 'dark', labelKey: 'themeDark', icon: Moon },
];

export function ThemeMenu() {
  const { t } = useTranslation('common');
  const { mode, resolved, setMode } = useAppTheme();
  const Icon = resolved === 'dark' ? Moon : Sun;

  return (
    <OptionsMenu
      label={t('toggleTheme')}
      icon={<Icon size={18} />}
      items={OPTIONS.map((option) => ({
        label: t(option.labelKey),
        icon: <option.icon size={16} />,
        checked: mode === option.value,
        onSelect: () => setMode(option.value),
      }))}
    />
  );
}
