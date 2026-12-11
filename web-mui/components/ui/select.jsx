'use client';

import * as React from 'react';
import Box from '@mui/material/Box';
import FormControl from '@mui/material/FormControl';
import ListSubheader from '@mui/material/ListSubheader';
import MenuItem from '@mui/material/MenuItem';
import MuiSelect from '@mui/material/Select';
import { ChevronDown } from 'lucide-react';

import { cn } from '@/lib/utils';

function visit(children, callback) {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    callback(child);
    if (child.props?.children) visit(child.props.children, callback);
  });
}

function flattenChildren(children) {
  const result = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment || child.type === SelectGroup) {
      result.push(...flattenChildren(child.props.children));
      return;
    }
    result.push(child);
  });
  return result;
}

function findElement(children, type) {
  let match = null;
  visit(children, (child) => {
    if (!match && child.type === type) match = child;
  });
  return match;
}

function collectOptions(children) {
  return flattenChildren(children).flatMap((child) => {
    if (child.type === SelectItem) return [child];
    if (child.type === SelectSeparator || child.type === SelectLabel) return [];
    if (child.props?.children) return collectOptions(child.props.children);
    return [];
  });
}

const Select = React.forwardRef(
  (
    { value, defaultValue = '', onValueChange, disabled = false, children, className, ...props },
    ref,
  ) => {
    const [internalValue, setInternalValue] = React.useState(defaultValue);
    const currentValue = value ?? internalValue;
    const trigger = findElement(children, SelectTrigger);
    const content = findElement(children, SelectContent);
    const valueElement = trigger ? findElement(trigger.props.children, SelectValue) : null;
    const options = content ? collectOptions(content.props.children) : [];
    const selected = options.find((option) => String(option.props.value) === String(currentValue));
    const placeholder = valueElement?.props?.placeholder;
    const isEmpty = currentValue == null || currentValue === '';

    return (
      <FormControl size="small" fullWidth={false} className={cn(className)}>
        <MuiSelect
          ref={ref}
          value={currentValue ?? ''}
          displayEmpty
          disabled={disabled}
          IconComponent={ChevronDown}
          onChange={(event) => {
            const next = event.target.value;
            if (value === undefined) setInternalValue(next);
            onValueChange?.(next, event);
          }}
          renderValue={() => {
            if (isEmpty) {
              return (
                <Box component="span" sx={{ color: 'text.secondary' }}>
                  {placeholder ?? ''}
                </Box>
              );
            }
            return selected?.props.children ?? currentValue;
          }}
          MenuProps={{
            slotProps: {
              paper: {
                sx: {
                  mt: 0.5,
                  border: 1,
                  borderColor: 'divider',
                  borderRadius: 1,
                  bgcolor: 'background.paper',
                  backgroundImage: 'none',
                },
              },
            },
          }}
          sx={{
            minWidth: 0,
            height: 36,
            bgcolor: 'transparent',
            fontSize: '0.875rem',
            '& .MuiOutlinedInput-notchedOutline': { borderColor: 'divider' },
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'text.secondary' },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
              borderColor: 'primary.main',
              borderWidth: 1,
            },
            '& .MuiSelect-select': {
              display: 'flex',
              alignItems: 'center',
              minHeight: '1.25em',
              py: 0,
              pl: 1.5,
              pr: 4,
            },
            '& .MuiSelect-icon': { color: 'text.secondary', fontSize: 18 },
          }}
          {...props}
        >
          {options.map((option, index) =>
            React.cloneElement(option, {
              key: option.key ?? String(option.props.value ?? index),
            }),
          )}
        </MuiSelect>
      </FormControl>
    );
  },
);
Select.displayName = 'Select';

const SelectGroup = ({ children }) => children;
SelectGroup.displayName = 'SelectGroup';

const SelectValue = ({ placeholder }) => placeholder ?? null;
SelectValue.displayName = 'SelectValue';

const SelectTrigger = ({ className, children }) => (
  <Box className={cn(className)} aria-hidden="true">
    {children}
  </Box>
);
SelectTrigger.displayName = 'SelectTrigger';

const SelectContent = ({ children }) => children;
SelectContent.displayName = 'SelectContent';

const SelectLabel = React.forwardRef(({ className, children, ...props }, ref) => (
  <ListSubheader
    ref={ref}
    disableSticky
    className={cn('px-2 py-1.5 text-sm font-semibold', className)}
    {...props}
  >
    {children}
  </ListSubheader>
));
SelectLabel.displayName = 'SelectLabel';

const SelectItem = React.forwardRef(({ className, children, ...props }, ref) => (
  <MenuItem
    ref={ref}
    className={cn('min-h-8 text-sm', className)}
    sx={{
      borderRadius: 0.5,
      mx: 0.5,
      my: 0.25,
      minHeight: 32,
      px: 1,
      '&.Mui-selected': {
        bgcolor: 'action.selected',
        fontWeight: 600,
      },
      '&.Mui-selected:hover': { bgcolor: 'action.selected' },
    }}
    {...props}
  >
    {children}
  </MenuItem>
));
SelectItem.displayName = 'SelectItem';

const SelectSeparator = React.forwardRef(({ className, ...props }, ref) => (
  <Box
    ref={ref}
    component="hr"
    className={cn('my-1 border-0 border-t border-border', className)}
    {...props}
  />
));
SelectSeparator.displayName = 'SelectSeparator';

function SelectScrollUpButton() {
  return null;
}

function SelectScrollDownButton() {
  return null;
}

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
};
