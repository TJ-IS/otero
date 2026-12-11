'use client';

import * as React from 'react';
import Divider from '@mui/material/Divider';

import { cn } from '@/lib/utils';

const Separator = React.forwardRef(
  ({ className, orientation = 'horizontal', decorative = true, sx, ...props }, ref) => (
    <Divider
      ref={ref}
      orientation={orientation}
      flexItem={orientation === 'vertical'}
      role={decorative ? 'presentation' : 'separator'}
      className={cn(
        'shrink-0 bg-border',
        orientation === 'horizontal' ? 'h-[1px] w-full' : 'h-full w-[1px]',
        className,
      )}
      sx={sx}
      {...props}
    />
  ),
);
Separator.displayName = 'Separator';

export { Separator };
