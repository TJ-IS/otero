import * as React from 'react';
import Box from '@mui/material/Box';
import MuiCard from '@mui/material/Card';
import Typography from '@mui/material/Typography';

import { cn } from '@/lib/utils';

const Card = React.forwardRef(({ className, sx, ...props }, ref) => (
  <MuiCard
    ref={ref}
    variant="outlined"
    className={cn('rounded-sm bg-transparent text-card-foreground', className)}
    sx={{ bgcolor: 'transparent', overflow: 'visible', ...sx }}
    {...props}
  />
));
Card.displayName = 'Card';

const CardHeader = React.forwardRef(({ className, sx, ...props }, ref) => (
  <Box
    ref={ref}
    className={cn('flex flex-col space-y-1.5 border-b border-border/80 p-4', className)}
    sx={sx}
    {...props}
  />
));
CardHeader.displayName = 'CardHeader';

const CardTitle = React.forwardRef(({ className, sx, ...props }, ref) => (
  <Typography
    ref={ref}
    component="div"
    variant="subtitle1"
    className={cn('font-semibold leading-none tracking-tight', className)}
    sx={{ fontSize: '1rem', fontWeight: 600, m: 0, ...sx }}
    {...props}
  />
));
CardTitle.displayName = 'CardTitle';

const CardDescription = React.forwardRef(({ className, sx, ...props }, ref) => (
  <Typography
    ref={ref}
    component="p"
    variant="body2"
    color="text.secondary"
    className={cn('text-sm text-muted-foreground', className)}
    sx={{ m: 0, ...sx }}
    {...props}
  />
));
CardDescription.displayName = 'CardDescription';

const CardContent = React.forwardRef(({ className, sx, ...props }, ref) => (
  <Box ref={ref} className={cn('p-4', className)} sx={sx} {...props} />
));
CardContent.displayName = 'CardContent';

const CardFooter = React.forwardRef(({ className, sx, ...props }, ref) => (
  <Box ref={ref} className={cn('flex items-center p-4 pt-0', className)} sx={sx} {...props} />
));
CardFooter.displayName = 'CardFooter';

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent };
