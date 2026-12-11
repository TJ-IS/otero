'use client';

import * as React from 'react';
import Box from '@mui/material/Box';
import MuiDialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils';

const DialogContext = React.createContext(null);

function useDialog() {
  const context = React.useContext(DialogContext);
  if (!context) throw new Error('Dialog components must be used inside <Dialog>');
  return context;
}

function Dialog({ open = false, onOpenChange, children }) {
  const setOpen = (next) => onOpenChange?.(next);
  return <DialogContext.Provider value={{ open, setOpen }}>{children}</DialogContext.Provider>;
}

function DialogPortal({ children }) {
  return children;
}

function DialogOverlay() {
  return null;
}

const DialogTrigger = React.forwardRef(({ asChild = false, children, onClick, ...props }, ref) => {
  const dialog = useDialog();
  const open = (event) => {
    onClick?.(event);
    if (!event.defaultPrevented) dialog.setOpen(true);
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
DialogTrigger.displayName = 'DialogTrigger';

const DialogContent = React.forwardRef(({ className, children, ...props }, ref) => {
  const dialog = useDialog();
  return (
    <MuiDialog
      ref={ref}
      open={dialog.open}
      onClose={() => dialog.setOpen(false)}
      maxWidth={false}
      fullWidth
      slotProps={{
        paper: {
          className: cn(
            'motion-panel relative m-4 flex max-h-[calc(100%-2rem)] flex-col gap-4 border bg-background p-6 shadow-md sm:rounded-sm',
            className,
          ),
          sx: { backgroundImage: 'none', m: 2, width: 'calc(100% - 2rem)' },
        },
      }}
      {...props}
    >
      <IconButton
        aria-label="Close"
        onClick={() => dialog.setOpen(false)}
        sx={{ position: 'absolute', right: 8, top: 8 }}
      >
        <X size={16} />
      </IconButton>
      {children}
    </MuiDialog>
  );
});
DialogContent.displayName = 'DialogContent';

const DialogClose = React.forwardRef(({ asChild = false, children, onClick, ...props }, ref) => {
  const dialog = useDialog();
  const close = (event) => {
    onClick?.(event);
    if (!event.defaultPrevented) dialog.setOpen(false);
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
DialogClose.displayName = 'DialogClose';

const DialogHeader = ({ className, ...props }) => (
  <Box className={cn('flex flex-col space-y-1.5 text-center sm:text-left', className)} {...props} />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }) => (
  <Box
    className={cn('flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2', className)}
    {...props}
  />
);
DialogFooter.displayName = 'DialogFooter';

const DialogTitle = React.forwardRef(({ className, ...props }, ref) => (
  <Typography
    ref={ref}
    component="h2"
    variant="h6"
    className={cn('text-lg font-semibold leading-none tracking-tight', className)}
    sx={{ m: 0 }}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

const DialogDescription = React.forwardRef(({ className, ...props }, ref) => (
  <Typography
    ref={ref}
    component="p"
    color="text.secondary"
    className={cn('text-sm text-muted-foreground', className)}
    sx={{ m: 0 }}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
