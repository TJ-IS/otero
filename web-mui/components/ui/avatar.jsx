'use client';

import * as React from 'react';
import Box from '@mui/material/Box';
import MuiAvatar from '@mui/material/Avatar';

import { cn } from '@/lib/utils';

const Avatar = React.forwardRef(({ className, children, ...props }, ref) => (
  <MuiAvatar
    ref={ref}
    className={cn('h-10 w-10 shrink-0 overflow-hidden rounded-full', className)}
    sx={{ width: 40, height: 40, ...props.sx }}
    {...props}
  >
    {children}
  </MuiAvatar>
));
Avatar.displayName = 'Avatar';

const AvatarImage = React.forwardRef(({ className, ...props }, ref) => (
  <Box
    ref={ref}
    component="img"
    className={cn('aspect-square h-full w-full', className)}
    sx={{ aspectRatio: '1 / 1', width: '100%', height: '100%', objectFit: 'cover', ...props.sx }}
    {...props}
  />
));
AvatarImage.displayName = 'AvatarImage';

const AvatarFallback = React.forwardRef(({ className, ...props }, ref) => (
  <Box
    ref={ref}
    className={cn(
      'flex h-full w-full items-center justify-center rounded-full bg-muted',
      className,
    )}
    sx={{
      display: 'flex',
      width: '100%',
      height: '100%',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: '50%',
      bgcolor: 'action.hover',
      ...props.sx,
    }}
    {...props}
  />
));
AvatarFallback.displayName = 'AvatarFallback';

export { Avatar, AvatarImage, AvatarFallback };
