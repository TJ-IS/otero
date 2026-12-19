/** Copy from HTTPS or from a development origin served over Tailscale HTTP. */
export async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  const focused = document.activeElement;
  const input = document.createElement('textarea');
  input.value = value;
  input.readOnly = true;
  input.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  // Keep focus inside an open dialog so the modal's focus trap permits copying.
  const container = focused?.closest('[role="dialog"], [role="alertdialog"]') || document.body;
  container.appendChild(input);
  try {
    input.select();
    if (!document.execCommand('copy')) throw new Error('Clipboard unavailable');
  } finally {
    input.remove();
    focused?.focus({ preventScroll: true });
  }
}
