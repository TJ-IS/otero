'use client';

import * as React from 'react';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import ListSubheader from '@mui/material/ListSubheader';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { Check, ChevronRight, Circle } from 'lucide-react';

import { cn } from '@/lib/utils';

const DropdownMenuContext = React.createContext(null);

function useDropdownMenu() {
  const context = React.useContext(DropdownMenuContext);
  if (!context) throw new Error('DropdownMenu components must be used inside <DropdownMenu>');
  return context;
}

function mergeRefs(...refs) {
  return (value) => {
    for (const ref of refs) {
      if (typeof ref === 'function') ref(value);
      else if (ref) ref.current = value;
    }
  };
}

function DropdownMenu({ children }) {
  const [open, setOpen] = React.useState(false);
  const [anchorEl, setAnchorEl] = React.useState(null);
  return (
    <DropdownMenuContext.Provider value={{ open, setOpen, anchorEl, setAnchorEl }}>
      {children}
    </DropdownMenuContext.Provider>
  );
}

const DropdownMenuTrigger = React.forwardRef(
  ({ asChild = false, children, onClick, ...props }, ref) => {
    const menu = useDropdownMenu();

    const open = (event) => {
      onClick?.(event);
      if (event.defaultPrevented) return;
      menu.setAnchorEl(event.currentTarget);
      menu.setOpen(true);
    };

    if (asChild && React.isValidElement(children)) {
      return React.cloneElement(children, {
        ref: mergeRefs(ref, children.ref),
        ...props,
        onClick: (event) => {
          children.props.onClick?.(event);
          open(event);
        },
      });
    }

    return (
      <button
        ref={ref}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={open}
        {...props}
      >
        {children}
      </button>
    );
  },
);
DropdownMenuTrigger.displayName = 'DropdownMenuTrigger';

const DropdownMenuContent = React.forwardRef(
  ({ className, align = 'center', sideOffset = 4, children, ...props }, ref) => {
    const menu = useDropdownMenu();
    const horizontal = align === 'end' ? 'right' : 'left';

    return (
      <Menu
        ref={ref}
        open={menu.open}
        anchorEl={menu.anchorEl}
        onClose={() => menu.setOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal }}
        transformOrigin={{ vertical: 'top', horizontal }}
        slotProps={{
          paper: {
            className: cn(className),
            sx: {
              mt: `${sideOffset}px`,
              minWidth: '8rem',
              maxHeight: 'min(24rem, 70vh)',
              overflowY: 'auto',
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              bgcolor: 'background.paper',
              color: 'text.primary',
              boxShadow: 3,
              backgroundImage: 'none',
            },
          },
        }}
        {...props}
      >
        {children}
      </Menu>
    );
  },
);
DropdownMenuContent.displayName = 'DropdownMenuContent';

function useItemClick(onClick) {
  const menu = useDropdownMenu();
  return (event) => {
    onClick?.(event);
    if (!event.defaultPrevented) menu.setOpen(false);
  };
}

const DropdownMenuItem = React.forwardRef(
  ({ className, inset, asChild = false, children, onClick, ...props }, ref) => {
    const handleClick = useItemClick(onClick);
    const child = asChild && React.isValidElement(children) ? children : null;

    if (child) {
      return (
        <MenuItem
          ref={ref}
          component={child.type}
          role="menuitem"
          {...child.props}
          {...props}
          onClick={handleClick}
          className={cn(
            'gap-2 text-sm text-foreground no-underline',
            inset && 'pl-8',
            className,
            child.props.className,
          )}
          sx={{ textDecoration: 'none', ...props.sx }}
        />
      );
    }

    return (
      <MenuItem
        ref={ref}
        role="menuitem"
        onClick={handleClick}
        className={cn('gap-2 text-sm', inset && 'pl-8', className)}
        sx={{
          minHeight: 32,
          borderRadius: 0.5,
          px: 1,
          py: 0.75,
          color: 'text.primary',
          '&:hover': { bgcolor: 'action.hover' },
          ...props.sx,
        }}
        {...props}
      >
        {children}
      </MenuItem>
    );
  },
);
DropdownMenuItem.displayName = 'DropdownMenuItem';

const DropdownMenuCheckboxItem = React.forwardRef(
  ({ className, children, checked, onClick, ...props }, ref) => (
    <DropdownMenuItem
      ref={ref}
      role="menuitemcheckbox"
      aria-checked={checked}
      onClick={onClick}
      className={cn('relative gap-2 pl-8', className)}
      {...props}
    >
      {checked ? <Check className="absolute left-2 size-4" aria-hidden="true" /> : null}
      {children}
    </DropdownMenuItem>
  ),
);
DropdownMenuCheckboxItem.displayName = 'DropdownMenuCheckboxItem';

const DropdownMenuRadioItem = React.forwardRef(
  ({ className, children, checked, onClick, ...props }, ref) => (
    <DropdownMenuItem
      ref={ref}
      role="menuitemradio"
      aria-checked={checked}
      onClick={onClick}
      className={cn('relative gap-2 pl-8', className)}
      {...props}
    >
      {checked ? (
        <Circle className="absolute left-2.5 size-2 fill-current" aria-hidden="true" />
      ) : null}
      {children}
    </DropdownMenuItem>
  ),
);
DropdownMenuRadioItem.displayName = 'DropdownMenuRadioItem';

const DropdownMenuLabel = React.forwardRef(({ className, inset, ...props }, ref) => (
  <ListSubheader
    ref={ref}
    disableSticky
    disableGutters
    className={cn('px-2 py-1.5 text-sm font-semibold', inset && 'pl-8', className)}
    sx={{
      bgcolor: 'transparent',
      color: 'text.secondary',
      lineHeight: 1.4,
      ...props.sx,
    }}
    {...props}
  />
));
DropdownMenuLabel.displayName = 'DropdownMenuLabel';

const DropdownMenuSeparator = React.forwardRef(({ className, ...props }, ref) => (
  <Divider
    ref={ref}
    component="li"
    className={cn('my-1', className)}
    sx={{ borderColor: 'divider', ...props.sx }}
    {...props}
  />
));
DropdownMenuSeparator.displayName = 'DropdownMenuSeparator';

const DropdownMenuShortcut = ({ className, ...props }) => (
  <Box
    component="span"
    className={cn('ml-auto text-xs tracking-widest opacity-60', className)}
    {...props}
  />
);
DropdownMenuShortcut.displayName = 'DropdownMenuShortcut';

const DropdownMenuGroup = React.forwardRef(({ className, ...props }, ref) => (
  <Box ref={ref} component="div" role="group" className={cn(className)} {...props} />
));
DropdownMenuGroup.displayName = 'DropdownMenuGroup';

function DropdownMenuPortal({ children }) {
  return children;
}

const DropdownMenuSub = ({ children }) => children;

const DropdownMenuSubTrigger = React.forwardRef(({ className, inset, children, ...props }, ref) => (
  <DropdownMenuItem ref={ref} className={cn(inset && 'pl-8', className)} {...props}>
    {children}
    <ChevronRight className="ml-auto size-4" />
  </DropdownMenuItem>
));
DropdownMenuSubTrigger.displayName = 'DropdownMenuSubTrigger';

const DropdownMenuSubContent = React.forwardRef(({ children }, _ref) => children);
DropdownMenuSubContent.displayName = 'DropdownMenuSubContent';

const DropdownMenuRadioGroup = ({ children }) => children;

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuGroup,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuRadioGroup,
};
