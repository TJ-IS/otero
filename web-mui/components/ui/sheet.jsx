'use client';

import * as React from 'react';
import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils';

const SheetContext = React.createContext(null);

function useSheet() {
  const context = React.useContext(SheetContext);
  if (!context) throw new Error('Sheet components must be used inside <Sheet>');
  return context;
}

function Sheet({ open = false, onOpenChange, children }) {
  const setOpen = (next) => onOpenChange?.(next);
  return <SheetContext.Provider value={{ open, setOpen }}>{children}</SheetContext.Provider>;
}

const SheetTrigger = React.forwardRef(({ asChild = false, children, onClick, ...props }, ref) => {
  const sheet = useSheet();
  const open = (event) => {
    onClick?.(event);
    if (!event.defaultPrevented) sheet.setOpen(true);
  };

  if (asChild && React.isValidElement(children)) {
    return React.cloneElement(children, {
      ref,
      ...props,
      onClick: (event) => {
        children.props.onClick?.(event);
        open(event);
      },
    });
  }

  return (
    <button ref={ref} type="button" onClick={open} {...props}>
      {children}
    </button>
  );
});
SheetTrigger.displayName = 'SheetTrigger';

const SheetClose = React.forwardRef(({ asChild = false, children, onClick, ...props }, ref) => {
  const sheet = useSheet();
  const close = (event) => {
    onClick?.(event);
    if (!event.defaultPrevented) sheet.setOpen(false);
  };

  if (asChild && React.isValidElement(children)) {
    return React.cloneElement(children, {
      ref,
      ...props,
      onClick: (event) => {
        children.props.onClick?.(event);
        close(event);
      },
    });
  }

  return (
    <button ref={ref} type="button" onClick={close} {...props}>
      {children}
    </button>
  );
});
SheetClose.displayName = 'SheetClose';

function SheetPortal({ children }) {
  return children;
}

function SheetOverlay() {
  return null;
}

const SheetContent = React.forwardRef(({ className, children, side = 'right', ...props }, ref) => {
  const sheet = useSheet();
  const anchor = side === 'left' ? 'left' : 'right';
  return (
    <Drawer
      ref={ref}
      anchor={anchor}
      open={sheet.open}
      onClose={() => sheet.setOpen(false)}
      slotProps={{
        paper: {
          className: cn(className),
          sx: {
            width: { xs: '100%', sm: side === 'left' ? 480 : '42%' },
            minWidth: { sm: side === 'left' ? 360 : 420 },
            bgcolor: 'background.default',
            backgroundImage: 'none',
            borderColor: 'divider',
            boxShadow: 8,
          },
        },
      }}
      {...props}
    >
      <IconButton
        aria-label="Close"
        onClick={() => sheet.setOpen(false)}
        sx={{ position: 'absolute', right: 12, top: 12 }}
      >
        <X size={16} />
      </IconButton>
      {children}
    </Drawer>
  );
});
SheetContent.displayName = 'SheetContent';

const SheetTitle = React.forwardRef(({ className, ...props }, ref) => (
  <Typography
    ref={ref}
    component="h2"
    variant="h6"
    className={cn('text-lg font-semibold text-foreground', className)}
    sx={{ m: 0, ...props.sx }}
    {...props}
  />
));
SheetTitle.displayName = 'SheetTitle';

const SheetDescription = React.forwardRef(({ className, ...props }, ref) => (
  <Typography
    ref={ref}
    component="p"
    color="text.secondary"
    className={cn('text-sm text-muted-foreground', className)}
    sx={{ m: 0, ...props.sx }}
    {...props}
  />
));
SheetDescription.displayName = 'SheetDescription';

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetPortal,
  SheetOverlay,
  SheetTitle,
  SheetDescription,
};
