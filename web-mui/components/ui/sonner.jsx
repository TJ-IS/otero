'use client';

import * as React from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import Snackbar from '@mui/material/Snackbar';
import Typography from '@mui/material/Typography';

const listeners = new Set();
let nextId = 1;

function emit(action) {
  for (const listener of listeners) listener(action);
}

function push(message, options = {}, severity = 'info', extra = {}) {
  const id = options.id ?? `toast-${nextId++}`;
  emit({
    type: 'add',
    toast: {
      id,
      message,
      description: options.description,
      duration: options.duration,
      severity,
      ...extra,
    },
  });
  return id;
}

export function toast(message, options) {
  return push(message, options, 'info');
}

toast.success = (message, options) => push(message, options, 'success');
toast.error = (message, options) => push(message, options, 'error');
toast.warning = (message, options) => push(message, options, 'warning');
toast.info = (message, options) => push(message, options, 'info');
toast.message = (message, options) => push(message, options, 'info', { variant: 'message' });
toast.loading = (message, options) =>
  push(message, { duration: Infinity, ...options }, 'info', { loading: true });
toast.dismiss = (id) => {
  emit({ type: 'dismiss', id });
};

const severityFor = (item) => {
  if (item.loading) return 'info';
  if (item.severity === 'message') return 'info';
  return item.severity || 'info';
};

export function Toaster() {
  const [items, setItems] = React.useState([]);

  React.useEffect(() => {
    const listener = (action) => {
      if (action.type === 'dismiss') {
        setItems((current) => current.filter((item) => item.id !== action.id));
        return;
      }

      const incoming = action.toast;
      setItems((current) => {
        const index = current.findIndex((item) => item.id === incoming.id);
        if (index < 0) return [...current, { ...incoming, revision: 0 }].slice(-5);
        const next = [...current];
        next[index] = {
          ...next[index],
          ...incoming,
          revision: (next[index].revision || 0) + 1,
        };
        return next;
      });
    };

    listeners.add(listener);
    return () => listeners.delete(listener);
  }, []);

  const dismiss = (id) => {
    setItems((current) => current.filter((item) => item.id !== id));
  };

  return (
    <Box
      aria-live="polite"
      sx={{
        position: 'fixed',
        right: { xs: 12, sm: 24 },
        bottom: { xs: 12, sm: 24 },
        zIndex: (theme) => theme.zIndex.snackbar,
        display: 'flex',
        flexDirection: 'column-reverse',
        alignItems: 'flex-end',
        gap: 1,
        width: { xs: 'calc(100vw - 24px)', sm: 'auto' },
        maxWidth: '28rem',
        pointerEvents: 'none',
      }}
    >
      {items.map((item) => (
        <Snackbar
          key={`${item.id}:${item.revision || 0}`}
          open
          autoHideDuration={
            item.duration === Infinity ? null : (item.duration ?? (item.loading ? null : 4500))
          }
          onClose={(_event, reason) => {
            if (reason === 'clickaway') return;
            dismiss(item.id);
          }}
          sx={{
            position: 'static',
            transform: 'none',
            pointerEvents: 'auto',
            width: { xs: '100%', sm: 'auto' },
          }}
        >
          <Alert
            severity={severityFor(item)}
            variant="filled"
            onClose={() => dismiss(item.id)}
            icon={
              item.loading ? (
                <CircularProgress size={16} color="inherit" sx={{ mt: '2px' }} />
              ) : undefined
            }
            sx={{
              width: '100%',
              alignItems: 'flex-start',
              boxShadow: 6,
              '& .MuiAlert-message': { minWidth: 0, width: '100%' },
            }}
          >
            <Typography component="div" variant="body2" sx={{ fontWeight: 600 }}>
              {item.message}
            </Typography>
            {item.description ? (
              <Typography component="div" variant="caption" sx={{ mt: 0.25, opacity: 0.9 }}>
                {item.description}
              </Typography>
            ) : null}
          </Alert>
        </Snackbar>
      ))}
    </Box>
  );
}
