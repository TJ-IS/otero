'use client';

import { useState } from 'react';
import { useColorScheme } from '@mui/material/styles';
import { Monitor, Moon, Sun } from 'lucide-react';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import ListItemIcon from '@mui/material/ListItemIcon';
import { useTranslation } from 'react-i18next';

const OPTIONS = [
  { value: 'system', labelKey: 'themeSystem', icon: Monitor },
  { value: 'light', labelKey: 'themeLight', icon: Sun },
  { value: 'dark', labelKey: 'themeDark', icon: Moon },
];

export function ThemeMenu() {
  const { t } = useTranslation('common');
  const { mode, resolvedMode, setMode } = useColorScheme();
  const [anchor, setAnchor] = useState(null);
  const Icon = resolvedMode === 'dark' ? Moon : Sun;

  return (
    <>
      <Tooltip title={t('toggleTheme')}>
        <IconButton
          size="small"
          onClick={(event) => setAnchor(event.currentTarget)}
          aria-label={t('toggleTheme')}
          sx={{ color: 'text.secondary' }}
        >
          <Icon size={17} strokeWidth={1.8} />
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {OPTIONS.map((option) => {
          const OptionIcon = option.icon;
          return (
            <MenuItem
              key={option.value}
              selected={mode === option.value}
              onClick={() => {
                setMode(option.value);
                setAnchor(null);
              }}
              sx={{ minWidth: 160, gap: 1.25, fontSize: 14 }}
            >
              <ListItemIcon sx={{ minWidth: '1.25rem !important', color: 'text.secondary' }}>
                <OptionIcon size={16} strokeWidth={1.8} />
              </ListItemIcon>
              {t(option.labelKey)}
            </MenuItem>
          );
        })}
      </Menu>
    </>
  );
}
