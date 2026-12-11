'use client';

import * as React from 'react';
import MuiSkeleton from '@mui/material/Skeleton';

import { cn } from '@/lib/utils';

const Skeleton = React.forwardRef(({ className, sx, ...props }, ref) => (
  <MuiSkeleton
    ref={ref}
    animation="pulse"
    variant="rounded"
    className={cn(className)}
    sx={{ bgcolor: 'action.hover', borderRadius: '2px', ...sx }}
    {...props}
  />
));
Skeleton.displayName = 'Skeleton';

export { Skeleton };
