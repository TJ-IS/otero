import * as React from 'react';
import Box from '@mui/material/Box';

import { cn } from '@/lib/utils';

const ScrollArea = React.forwardRef(({ className, children, ...props }, ref) => (
  <Box ref={ref} className={cn('relative overflow-auto', className)} {...props}>
    {children}
  </Box>
));
ScrollArea.displayName = 'ScrollArea';

const ScrollBar = React.forwardRef((_props, _ref) => null);
ScrollBar.displayName = 'ScrollBar';

export { ScrollArea, ScrollBar };
