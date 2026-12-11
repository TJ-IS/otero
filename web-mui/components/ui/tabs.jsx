'use client';

import * as React from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';

import { cn } from '@/lib/utils';

const TabsContext = React.createContext(null);

function useTabs() {
  const context = React.useContext(TabsContext);
  if (!context) throw new Error('Tabs components must be used inside <Tabs>');
  return context;
}

function Tabs({ value, defaultValue, onValueChange, className, children, ...props }) {
  const [internalValue, setInternalValue] = React.useState(defaultValue);
  const baseId = React.useId();
  const currentValue = value ?? internalValue;
  const setValue = (next) => {
    if (value === undefined) setInternalValue(next);
    onValueChange?.(next);
  };

  return (
    <TabsContext.Provider value={{ value: currentValue, setValue, baseId }}>
      <Box className={cn('flex flex-col', className)} {...props}>
        {children}
      </Box>
    </TabsContext.Provider>
  );
}

const TabsList = React.forwardRef(({ className, onKeyDown, ...props }, ref) => {
  const tabs = useTabs();

  const handleKeyDown = (event) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;

    const items = [...event.currentTarget.querySelectorAll('[role="tab"]:not([disabled])')];
    if (!items.length) return;
    event.preventDefault();

    const currentIndex = items.indexOf(document.activeElement);
    let nextIndex;
    if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    else if (currentIndex < 0) nextIndex = 0;
    else {
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      nextIndex = (currentIndex + delta + items.length) % items.length;
    }

    const next = items[nextIndex];
    next.focus();
    const nextValue = next.getAttribute('data-value');
    if (nextValue != null) tabs.setValue(nextValue);
  };

  return (
    <Box
      ref={ref}
      role="tablist"
      className={cn(
        'inline-flex h-9 items-center justify-start gap-4 border-b border-border/80 text-muted-foreground',
        className,
      )}
      onKeyDown={handleKeyDown}
      {...props}
    />
  );
});
TabsList.displayName = 'TabsList';

const TabsTrigger = React.forwardRef(({ className, value, onClick, ...props }, ref) => {
  const tabs = useTabs();
  const selected = tabs.value === value;
  return (
    <ButtonBase
      ref={ref}
      role="tab"
      value={value}
      data-value={value}
      id={`${tabs.baseId}-tab-${value}`}
      aria-controls={`${tabs.baseId}-panel-${value}`}
      tabIndex={selected ? 0 : -1}
      aria-selected={selected}
      data-state={selected ? 'active' : 'inactive'}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) tabs.setValue(value);
      }}
      className={cn(
        'relative inline-flex h-9 items-center justify-center whitespace-nowrap border-b-2 border-transparent px-0.5 text-sm font-medium ring-offset-background transition-[color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:border-brand data-[state=active]:text-foreground',
        className,
      )}
      sx={{
        borderBottom: '2px solid transparent',
        '&[data-state="active"]': { borderBottomColor: 'hsl(var(--brand))' },
      }}
      {...props}
    />
  );
});
TabsTrigger.displayName = 'TabsTrigger';

const TabsContent = React.forwardRef(({ className, value, ...props }, ref) => {
  const tabs = useTabs();
  if (tabs.value !== value) return null;
  return (
    <Box
      ref={ref}
      role="tabpanel"
      id={`${tabs.baseId}-panel-${value}`}
      aria-labelledby={`${tabs.baseId}-tab-${value}`}
      tabIndex={0}
      data-state="active"
      className={cn(
        'mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        className,
      )}
      {...props}
    />
  );
});
TabsContent.displayName = 'TabsContent';

export { Tabs, TabsList, TabsTrigger, TabsContent };
