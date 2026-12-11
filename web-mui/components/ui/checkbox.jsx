'use client';

import * as React from 'react';
import MuiCheckbox from '@mui/material/Checkbox';

import { cn } from '@/lib/utils';

const Checkbox = React.forwardRef(
  ({ className, checked, onCheckedChange, onChange, size = 'small', sx, ...props }, ref) => (
    <MuiCheckbox
      ref={ref}
      size={size}
      checked={checked}
      onChange={(event, value) => {
        onChange?.(event, value);
        onCheckedChange?.(value);
      }}
      className={cn('shrink-0', className)}
      sx={{ p: 0.25, '& .MuiSvgIcon-root': { fontSize: 18 }, ...sx }}
      {...props}
    />
  ),
);
Checkbox.displayName = 'Checkbox';

export { Checkbox };
