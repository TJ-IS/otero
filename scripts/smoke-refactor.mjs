#!/usr/bin/env node
/**
 * Smoke-test the three-process refactor deployment:
 * Next public site -> Go Open API -> Node operations/workbench.
 *
 * Usage:
 *   node scripts/smoke-refactor.mjs --base http://127.0.0.1:3100
 *   node scripts/smoke-refactor.mjs --base http://127.0.0.1:3100 --timeout 90000
 */
const args = process.argv.slice(2);

function arg(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const base = arg('base', 'http://127.0.0.1:3100').replace(/\/$/, '');
const timeoutMs = Number(arg('timeout', '60000'));
const requireWorkbench = !args.includes('--no-workbench');

async function request(path) {
  const response = await fetch(`${base}${path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  return { response, body: await response.text() };
}

async function waitFor(path, check, label) {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const result = await request(path);
      const problem = check(result);
      if (!problem) return result;
      lastError = problem;
    } catch (error) {
      lastError = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`${label} did not become healthy: ${lastError}`);
}

function json(result) {
  try {
    return JSON.parse(result.body);
  } catch {
    return null;
  }
}

const checks = [
  {
    path: '/health',
    label: 'health',
    check({ response, body }) {
      if (response.status !== 200) return `status ${response.status}`;
      const payload = json({ body });
      if (!payload?.ok) return 'missing ok:true';
      return null;
    },
  },
  {
    path: '/api/open/v1/journals',
    label: 'open journals',
    check({ response, body }) {
      if (response.status !== 200) return `status ${response.status}`;
      const payload = json({ body });
      if (!Array.isArray(payload?.journals)) return 'missing journals array';
      if (payload.journals.length !== 11) return `${payload.journals.length} journals`;
      return null;
    },
  },
  {
    path: '/robots.txt',
    label: 'robots',
    check({ response, body }) {
      if (response.status !== 200) return `status ${response.status}`;
      if (!/text\/plain/i.test(response.headers.get('content-type') || '')) {
        return 'not a text response';
      }
      if (!body.includes('/sitemap.xml')) return 'missing sitemap';
      return null;
    },
  },
  {
    path: '/llms.txt',
    label: 'llms',
    check({ response, body }) {
      if (response.status !== 200) return `status ${response.status}`;
      if (!body.includes('npx skills add')) return 'missing skills install command';
      return null;
    },
  },
  {
    path: '/sitemap.xml',
    label: 'sitemap',
    check({ response, body }) {
      if (response.status !== 200) return `status ${response.status}`;
      if (!body.includes('/library')) return 'missing library URL';
      return null;
    },
  },
];

if (requireWorkbench) {
  checks.push({
    path: '/workbench/library',
    label: 'workbench',
    check({ response, body }) {
      if (response.status !== 200) return `status ${response.status}`;
      if (!/text\/html/i.test(response.headers.get('content-type') || '')) {
        return 'not an HTML response';
      }
      if (!body.includes('/_next/static/')) return 'missing Next.js assets';
      if (!/workbench/i.test(body)) return 'missing workbench payload';
      return null;
    },
  });
}

try {
  for (const check of checks) {
    await waitFor(check.path, check.check, check.label);
    console.log(`✓ ${check.label} (${check.path})`);
  }
  console.log(`Smoke OK: ${base}`);
} catch (error) {
  console.error(`Smoke failed: ${error.message}`);
  process.exitCode = 1;
}
