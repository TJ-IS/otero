'use client';

import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { FileText } from 'lucide-react';

export function PdfButton({ endpoint }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  async function openPdf() {
    setPending(true);
    setMessage('');
    try {
      const response = await fetch(endpoint, {
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 404) {
        setMessage('This article has no PDF in the library.');
        return;
      }
      if (!response.ok) throw new Error('PDF request failed');
      const { url } = await response.json();
      if (typeof url !== 'string' || !url.startsWith('/api/attachments/'))
        throw new Error('Invalid PDF URL');
      window.location.assign(url);
    } catch {
      setMessage('The PDF could not be opened. Please try again.');
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="pdf-action">
      <Button
        variant="contained"
        loading={pending}
        onClick={openPdf}
        startIcon={<FileText size={16} strokeWidth={1.65} />}
      >
        Open PDF
      </Button>
      {message && <Alert severity="info">{message}</Alert>}
    </div>
  );
}
