import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../web-mui/', import.meta.url));
const ts = createRequire(path.join(root, 'package.json'))('typescript');
const issues = [];
const imported = new Set();

function checkControls(filename, source) {
  const file = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(file);
      const location = `${filename}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      if (tag === 'GlassButtonGroupItem') {
        const group = ts.findAncestor(
          node,
          (parent) =>
            ts.isJsxElement(parent) &&
            ['GlassButtonGroup', 'ToolbarGroup'].includes(
              parent.openingElement.tagName.getText(file),
            ),
        );
        if (!group) issues.push(`GlassButtonGroupItem requires a toolbar at ${location}`);
      }
      if (tag === 'GlassInput' || tag === 'QueryField') {
        const attributes = node.attributes.getText(file);
        if (/\b(?:optics|tint|blur)=|(?:^|[\s"'])(?:h-|rounded-)/.test(attributes))
          issues.push(`Use shared field materials and size at ${location}`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}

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
    if (/\.[jt]sx$/.test(filename)) checkControls(filename, source);
    if (
      filename.endsWith('.css') &&
      /\.(?:query|library-search|glass-field)(?::[\w()-]+)*\s*\{[^{}]*(?:\bheight|border-radius)\s*:/.test(
        source,
      )
    )
      issues.push(`Set search shape and height through the shared field size in ${filename}`);
    if (
      (filename !== 'components/glass/actions.jsx' &&
        source.includes('liquid-glass/glass-input')) ||
      (filename !== 'components/glass/toolbar.jsx' && source.includes('@ui-sdk/react/button'))
    )
      issues.push(`Use the shared glass controls in ${filename}`);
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
