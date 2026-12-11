import * as React from 'react';
import InputBase from '@mui/material/InputBase';

import { cn } from '@/lib/utils';

const Textarea = React.forwardRef(({ className, sx, ...props }, ref) => (
  <InputBase
    inputRef={ref}
    multiline
    minRows={2}
    className={cn(
      'flex min-h-[60px] w-full rounded-sm border border-input bg-transparent px-3 py-2 text-base transition-[color,border-color,box-shadow] duration-150 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
      className,
    )}
    sx={{ alignItems: 'flex-start', '& textarea': { p: 0 }, ...sx }}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export { Textarea };
