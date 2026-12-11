'use client';

import * as React from 'react';
import Box from '@mui/material/Box';
import { alpha, useTheme } from '@mui/material/styles';

import { cn } from '@/lib/utils';

function variantStyles(theme, variant) {
  switch (variant) {
    case 'secondary':
      return {
        bgcolor: alpha(theme.palette.text.primary, 0.06),
        color: theme.palette.text.primary,
      };
    case 'destructive':
      return {
        bgcolor: theme.palette.error.main,
        color: theme.palette.error.contrastText,
      };
    case 'success':
      return {
        bgcolor: alpha(theme.palette.success.main, 0.14),
        color: theme.palette.success.dark,
      };
    case 'warning':
      return {
        bgcolor: alpha(theme.palette.warning.main, 0.16),
        color: theme.palette.warning.dark,
      };
    case 'outline':
      return {
        bgcolor: 'transparent',
        borderColor: theme.palette.divider,
        color: theme.palette.text.primary,
      };
    default:
      return {
        bgcolor: theme.palette.primary.main,
        color: theme.palette.primary.contrastText,
      };
  }
}

function Badge({ className, variant = 'default', sx, ...props }) {
  const theme = useTheme();
  return (
    <Box
      component="span"
      className={cn(
        'inline-flex items-center rounded-sm border px-2 py-0.5 text-xs font-medium',
        className,
      )}
      sx={{
        borderColor: 'transparent',
        lineHeight: 1.35,
        ...variantStyles(theme, variant),
        ...sx,
      }}
      {...props}
    />
  );
}

export { Badge };
