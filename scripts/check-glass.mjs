import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../web-mui/', import.meta.url));
const issues = [];
const imported = new Set();

for (const entry of [
  'components/apple',
  'components/ui',
  'app/apple.css',
  'app/site.css',
  'app/workbench.css',
  'app/workbench.source.css',
  'tailwind.config.js',
]) {
  if (existsSync(path.join(root, entry))) issues.push(entry);
}
for (const folder of ['components', 'app', 'lib', 'contexts', 'hooks']) {
  for (const entry of readdirSync(path.join(root, folder), { recursive: true })) {
    if (!/\.(?:jsx?|tsx?|css)$/.test(entry) || entry.startsWith('liquid-glass/')) continue;
    const filename = path.join(folder, entry);
    const source = readFileSync(path.join(root, filename), 'utf8');
    if (
      /<(?:button|select|dialog)\b|<input(?!\s+[^>]*type="file"[^>]*hidden\b)/.test(source) ||
      (/<textarea\b/.test(source) && filename !== 'components/glass/actions.jsx') ||
      /className="(?:grouped|panel|callout|loading-row|editor-error|reader-error)(?:\s|")/.test(
        source,
      ) ||
      /<Action\b[^>]*\b(?:startIcon|endIcon)=/.test(source)
    )
      issues.push(`Non-glass control in ${filename}`);
    if (
      /glisse|(?:components\/|\.\/)(?:ui|apple)\/|--(?:otero|lg|apple)-|(?<!-)apple-|bg-brand\b|@mui\//i.test(
        source,
      )
    )
      issues.push(filename);
    for (const match of source.matchAll(/from ['"](?:[^'"]*\/)?liquid-glass\/([^'"]+)['"]/g)) {
      imported.add(match[1]);
    }
  }
}
for (const module of [
  'button',
  'button-group',
  'input',
  'search',
  'select',
  'menu',
  'popover',
  'card',
  'layer',
  'dialog',
  'tabs',
  'slide-to-confirm',
  'toast',
  'badge',
]) {
  if (!imported.has(`glass-${module}`)) issues.push(`Unused glass-${module}`);
}
for (const control of ['Checkbox', 'RangeSlider']) {
  if (!imported.has(`controls/${control}`)) issues.push(`Unused ${control}`);
}
const { dependencies, devDependencies } = JSON.parse(
  readFileSync(path.join(root, 'package.json'), 'utf8'),
);
for (const pkg of Object.keys({ ...dependencies, ...devDependencies })) {
  if (/^(glisse|@mui\/|@emotion\/|@radix-ui\/)/.test(pkg)) issues.push(pkg);
}
if (issues.length) throw new Error(`UI migration check failed\n${issues.join('\n')}`);
console.log(`Liquid Glass imports verified for ${imported.size} modules`);
