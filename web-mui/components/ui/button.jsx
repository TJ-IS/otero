'use client';

import * as React from 'react';
import MuiButton from '@mui/material/Button';
import { cva } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm text-sm font-medium transition-colors focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'border border-input bg-transparent hover:border-primary/50 hover:text-primary',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-sm px-3 text-xs',
        lg: 'h-10 rounded-sm px-8',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

function muiVariant(variant) {
  return (
    {
      default: 'contained',
      destructive: 'contained',
      outline: 'outlined',
      secondary: 'outlined',
      ghost: 'text',
      link: 'text',
    }[variant || 'default'] || 'contained'
  );
}

function buttonColor(variant) {
  if (variant === 'destructive') return 'error';
  return 'primary';
}

function buttonSize(size) {
  if (size === 'sm') return 'small';
  if (size === 'lg') return 'large';
  return 'medium';
}

function buttonSx(size, sx) {
  return {
    minWidth: 0,
    height: size === 'sm' ? 32 : size === 'lg' ? 40 : 36,
    px: size === 'icon' ? 0 : undefined,
    width: size === 'icon' ? 36 : undefined,
    gap: 0.75,
    whiteSpace: 'nowrap',
    textTransform: 'none',
    fontWeight: 600,
    '& svg': { flexShrink: 0 },
    ...sx,
  };
}

const Button = React.forwardRef(
  ({ className, variant, size, asChild = false, children, sx, ...props }, ref) => {
    if (asChild && React.isValidElement(children)) {
      const child = children;
      return (
        <MuiButton
          ref={ref}
          component={child.type}
          variant={muiVariant(variant)}
          color={buttonColor(variant)}
          size={buttonSize(size)}
          {...child.props}
          {...props}
          className={cn(
            'motion-press',
            buttonVariants({ variant, size }),
            className,
            child.props.className,
          )}
          sx={buttonSx(size, sx ?? child.props.sx)}
        >
          {child.props.children}
        </MuiButton>
      );
    }

    return (
      <MuiButton
        ref={ref}
        variant={muiVariant(variant)}
        color={buttonColor(variant)}
        size={buttonSize(size)}
        className={cn('motion-press', className)}
        sx={buttonSx(size, sx)}
        {...props}
      >
        {children}
      </MuiButton>
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
