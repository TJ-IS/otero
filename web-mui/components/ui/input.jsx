import * as React from 'react';
import InputBase from '@mui/material/InputBase';

import { cn } from '@/lib/utils';

const Input = React.forwardRef(({ className, type = 'text', sx, ...props }, ref) => (
  <InputBase
    inputRef={ref}
    type={type}
    className={cn(
      'flex h-9 w-full rounded-sm border border-input bg-transparent px-3 py-1 text-base transition-[color,border-color,box-shadow] duration-150 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
      className,
    )}
    sx={{ '& input': { height: '1.25em', p: 0 }, ...sx }}
    {...props}
  />
));
Input.displayName = 'Input';

export { Input };
