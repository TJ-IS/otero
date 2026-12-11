import * as React from 'react';
import MuiButton from '@mui/material/Button';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'motion-press inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm text-sm font-medium transition-[color,background-color,border-color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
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
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  if (import.meta.env.MODE === 'workbench' && !asChild) {
    const muiVariant = {
      default: 'contained',
      destructive: 'contained',
      outline: 'outlined',
      secondary: 'outlined',
      ghost: 'text',
      link: 'text',
    }[variant || 'default'];
    return (
      <MuiButton
        ref={ref}
        variant={muiVariant}
        color={variant === 'destructive' ? 'error' : 'primary'}
        size={size === 'sm' || size === 'lg' ? (size === 'lg' ? 'large' : 'small') : 'medium'}
        sx={{
          minWidth: 0,
          height: size === 'sm' ? 32 : size === 'lg' ? 40 : 36,
          px: size === 'icon' ? 0 : undefined,
          width: size === 'icon' ? 36 : undefined,
          gap: 0.75,
          whiteSpace: 'nowrap',
          '& svg': { flexShrink: 0 },
        }}
        className={cn('motion-press', className)}
        {...props}
      />
    );
  }
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
});
Button.displayName = 'Button';

export { Button, buttonVariants };
