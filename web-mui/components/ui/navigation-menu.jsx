'use client';

import * as React from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Menu from '@mui/material/Menu';
import { ChevronDown } from 'lucide-react';

import { cn } from '@/lib/utils';

const NavigationMenuContext = React.createContext(null);
const NavigationMenuItemContext = React.createContext(null);

function useNavigationMenu() {
  const context = React.useContext(NavigationMenuContext);
  if (!context) {
    throw new Error('NavigationMenu components must be used inside <NavigationMenu>');
  }
  return context;
}

function useNavigationMenuItem() {
  const context = React.useContext(NavigationMenuItemContext);
  if (!context) {
    throw new Error('NavigationMenu item content must be used inside <NavigationMenuItem>');
  }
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

const NavigationMenu = React.forwardRef(
  ({ className, children, viewport: _viewport = true, ...props }, ref) => (
    <NavigationMenuContext.Provider value={{}}>
      <Box
        ref={ref}
        component="nav"
        className={cn('relative z-10 flex max-w-max flex-1 items-center justify-center', className)}
        {...props}
      >
        {children}
      </Box>
    </NavigationMenuContext.Provider>
  ),
);
NavigationMenu.displayName = 'NavigationMenu';

const NavigationMenuList = React.forwardRef(({ className, ...props }, ref) => (
  <Box
    ref={ref}
    component="ul"
    className={cn('m-0 flex flex-1 list-none items-center justify-center gap-1 p-0', className)}
    {...props}
  />
));
NavigationMenuList.displayName = 'NavigationMenuList';

const NavigationMenuItem = React.forwardRef(({ className, children, ...props }, ref) => {
  const [open, setOpen] = React.useState(false);
  const [anchorEl, setAnchorEl] = React.useState(null);
  const closeTimer = React.useRef(null);

  const cancelClose = React.useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);

  const close = React.useCallback(() => {
    cancelClose();
    setOpen(false);
  }, [cancelClose]);

  const scheduleClose = React.useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  }, [cancelClose]);

  React.useEffect(() => () => cancelClose(), [cancelClose]);

  return (
    <NavigationMenuItemContext.Provider
      value={{ open, setOpen, anchorEl, setAnchorEl, close, scheduleClose, cancelClose }}
    >
      <Box
        ref={ref}
        component="li"
        className={cn('relative', className)}
        onMouseEnter={() => {
          cancelClose();
          if (anchorEl) setOpen(true);
        }}
        onMouseLeave={() => {
          if (open) scheduleClose();
        }}
        {...props}
      >
        {children}
      </Box>
    </NavigationMenuItemContext.Provider>
  );
});
NavigationMenuItem.displayName = 'NavigationMenuItem';

const navigationMenuTriggerStyle = () =>
  'group inline-flex h-9 w-max items-center justify-center gap-1.5 border-b-2 border-transparent bg-transparent px-2 text-xs font-medium text-muted-foreground transition-colors hover:border-brand/50 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=open]:border-brand/50 data-[state=open]:text-brand sm:px-2.5';

const NavigationMenuTrigger = React.forwardRef(
  ({ className, children, onClick, ...props }, ref) => {
    const item = useNavigationMenuItem();
    const handleClick = (event) => {
      onClick?.(event);
      if (event.defaultPrevented) return;
      item.setAnchorEl(event.currentTarget);
      item.setOpen((value) => !value);
    };

    return (
      <ButtonBase
        ref={ref}
        type="button"
        aria-haspopup="menu"
        aria-expanded={item.open}
        data-state={item.open ? 'open' : 'closed'}
        onClick={handleClick}
        onMouseEnter={(event) => {
          props.onMouseEnter?.(event);
          item.setAnchorEl(event.currentTarget);
          item.setOpen(true);
        }}
        className={cn(navigationMenuTriggerStyle(), className)}
        sx={{
          '&:hover': { color: 'primary.main' },
          '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' },
        }}
        {...props}
      >
        {children}
        <ChevronDown
          className={cn(
            'relative top-px size-3 transition-transform duration-200',
            item.open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </ButtonBase>
    );
  },
);
NavigationMenuTrigger.displayName = 'NavigationMenuTrigger';

const NavigationMenuContent = React.forwardRef(({ className, children, ...props }, ref) => {
  const item = useNavigationMenuItem();

  return (
    <Menu
      ref={ref}
      open={item.open}
      anchorEl={item.anchorEl}
      onClose={item.close}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      slotProps={{
        paper: {
          className: cn(className),
          sx: {
            mt: 0.75,
            minWidth: '11rem',
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            bgcolor: 'background.paper',
            color: 'text.primary',
            boxShadow: 3,
            backgroundImage: 'none',
          },
        },
        list: {
          onMouseEnter: item.cancelClose,
          onMouseLeave: item.scheduleClose,
        },
      }}
      {...props}
    >
      {children}
    </Menu>
  );
});
NavigationMenuContent.displayName = 'NavigationMenuContent';

const NavigationMenuLink = React.forwardRef(
  ({ asChild = false, className, children, onClick, ...props }, ref) => {
    const item = React.useContext(NavigationMenuItemContext);
    const handleClick = (event) => {
      onClick?.(event);
      if (!event.defaultPrevented) item?.close();
    };

    if (asChild && React.isValidElement(children)) {
      return React.cloneElement(children, {
        ref: mergeRefs(ref, children.ref),
        ...props,
        onClick: (event) => {
          children.props.onClick?.(event);
          handleClick(event);
        },
      });
    }

    return (
      <Box
        ref={ref}
        component="a"
        className={cn('no-underline', className)}
        onClick={handleClick}
        {...props}
      >
        {children}
      </Box>
    );
  },
);
NavigationMenuLink.displayName = 'NavigationMenuLink';

function NavigationMenuViewport() {
  return null;
}

function NavigationMenuIndicator() {
  return null;
}

export {
  navigationMenuTriggerStyle,
  NavigationMenu,
  NavigationMenuList,
  NavigationMenuItem,
  NavigationMenuContent,
  NavigationMenuTrigger,
  NavigationMenuLink,
  NavigationMenuIndicator,
  NavigationMenuViewport,
};
