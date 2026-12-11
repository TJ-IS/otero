'use client';

import * as React from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MuiDialog from '@mui/material/Dialog';
import Typography from '@mui/material/Typography';

import { cn } from '@/lib/utils';

const AlertDialogContext = React.createContext(null);

function useAlertDialog() {
  const context = React.useContext(AlertDialogContext);
  if (!context) throw new Error('AlertDialog components must be used inside <AlertDialog>');
  return context;
}

function AlertDialog({ open = false, onOpenChange, children }) {
  const setOpen = (next) => onOpenChange?.(next);
  return (
    <AlertDialogContext.Provider value={{ open, setOpen }}>{children}</AlertDialogContext.Provider>
  );
}

function AlertDialogPortal({ children }) {
  return children;
}

function AlertDialogOverlay() {
  return null;
}

const AlertDialogTrigger = React.forwardRef(
  ({ asChild = false, children, onClick, ...props }, ref) => {
    const dialog = useAlertDialog();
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
  },
);
AlertDialogTrigger.displayName = 'AlertDialogTrigger';

const AlertDialogContent = React.forwardRef(({ className, children, ...props }, ref) => {
  const dialog = useAlertDialog();
  return (
    <MuiDialog
      ref={ref}
      open={dialog.open}
      onClose={(_event, reason) => {
        if (reason === 'backdropClick' || reason === 'escapeKeyDown') return;
        dialog.setOpen(false);
      }}
      maxWidth={false}
      fullWidth
      slotProps={{
        paper: {
          role: 'alertdialog',
          className: cn(
            'motion-panel m-4 flex max-h-[calc(100%-2rem)] max-w-lg flex-col gap-4 border bg-background p-6 shadow-md sm:rounded-sm',
            className,
          ),
          sx: { backgroundImage: 'none', m: 2, width: 'calc(100% - 2rem)' },
        },
      }}
      {...props}
    >
      {children}
    </MuiDialog>
  );
});
AlertDialogContent.displayName = 'AlertDialogContent';

function AlertDialogHeader({ className, ...props }) {
  return (
    <Box className={cn('flex flex-col space-y-2 text-center sm:text-left', className)} {...props} />
  );
}
AlertDialogHeader.displayName = 'AlertDialogHeader';

function AlertDialogFooter({ className, ...props }) {
  return (
    <Box
      className={cn('flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2', className)}
      {...props}
    />
  );
}
AlertDialogFooter.displayName = 'AlertDialogFooter';

const AlertDialogTitle = React.forwardRef(({ className, ...props }, ref) => (
  <Typography
    ref={ref}
    component="h2"
    variant="h6"
    className={cn('text-lg font-semibold', className)}
    sx={{ m: 0 }}
    {...props}
  />
));
AlertDialogTitle.displayName = 'AlertDialogTitle';

const AlertDialogDescription = React.forwardRef(({ className, ...props }, ref) => (
  <Typography
    ref={ref}
    component="p"
    color="text.secondary"
    className={cn('text-sm text-muted-foreground', className)}
    sx={{ m: 0 }}
    {...props}
  />
));
AlertDialogDescription.displayName = 'AlertDialogDescription';

const AlertDialogAction = React.forwardRef(({ className, onClick, ...props }, ref) => {
  const dialog = useAlertDialog();
  return (
    <Button
      ref={ref}
      variant="contained"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) dialog.setOpen(false);
      }}
      className={cn(className)}
      {...props}
    />
  );
});
AlertDialogAction.displayName = 'AlertDialogAction';

const AlertDialogCancel = React.forwardRef(({ className, onClick, ...props }, ref) => {
  const dialog = useAlertDialog();
  return (
    <Button
      ref={ref}
      variant="outlined"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) dialog.setOpen(false);
      }}
      className={cn('mt-2 sm:mt-0', className)}
      {...props}
    />
  );
});
AlertDialogCancel.displayName = 'AlertDialogCancel';

export {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogOverlay,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
};
