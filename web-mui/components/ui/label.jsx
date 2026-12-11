import * as React from 'react';
import Typography from '@mui/material/Typography';

import { cn } from '@/lib/utils';

const Label = React.forwardRef(({ className, sx, ...props }, ref) => (
  <Typography
    ref={ref}
    component="label"
    variant="body2"
    className={cn('text-sm font-medium leading-none', className)}
    sx={{ display: 'inline-block', m: 0, ...sx }}
    {...props}
  />
));
Label.displayName = 'Label';

export { Label };
