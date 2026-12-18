#!/usr/bin/env node
/**
 * Smoke-test the two-process deployment:
 * React Router locale shell -> complete Go API.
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

async function request(pathname) {
  const response = await fetch(`${base}${pathname}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  return {
    response,
    body: await response.text(),
    location: response.headers.get('location') || '',
  };
}

async function waitFor(pathname, check, label) {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const result = await request(pathname);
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

function json(body) {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function htmlCheck({ response, body }, { lang }) {
  if (response.status !== 200) return `status ${response.status}`;
  if (!/text\/html/i.test(response.headers.get('content-type') || '')) {
    return 'not an HTML response';
  }
  if (!body.includes('Otero')) return 'missing Otero shell';
  if (!/\/assets\/[^"']+\.js/.test(body)) return 'missing React Router assets';
  if (lang && !body.includes(`<html lang="${lang}"`)) return `missing html lang=${lang}`;
  return null;
}

const checks = [
  {
    path: '/health',
    label: 'health',
    check({ response, body }) {
      if (response.status !== 200) return `status ${response.status}`;
      if (!json(body)?.ok) return 'missing ok:true';
      return null;
    },
  },
  {
    path: '/api/open/v1/journals',
    label: 'open journals',
    check({ response, body }) {
      if (response.status !== 200) return `status ${response.status}`;
      const payload = json(body);
      if (!Array.isArray(payload?.journals)) return 'missing journals array';
      if (payload.journals.length !== 11) return `${payload.journals.length} journals`;
      return null;
    },
  },
  ...['en', 'zh-CN'].map((locale) => ({
    path: '/' + locale + '?year=2022&search=design',
    label: locale + ' library redirect',
    check({ response, location }) {
      const target = new URL(location, base);
      if (response.status !== 307) return 'status ' + response.status;
      if (
        target.pathname !== '/' + locale + '/library' ||
        target.search !== '?year=2022&search=design'
      )
        return 'redirects to ' + location;
      return null;
    },
  })),
  {
    path: '/en/library',
    label: 'English library',
    check: (result) => htmlCheck(result, { lang: 'en' }),
  },
  {
    path: '/zh-CN/library',
    label: 'Chinese library',
    check: (result) => htmlCheck(result, { lang: 'zh-CN' }),
  },
  {
    path: '/en/dashboard',
    label: 'dashboard',
    check: (result) => htmlCheck(result, { lang: 'en' }),
  },
  {
    path: '/',
    label: 'root locale redirect',
    check({ response, location }) {
      if (response.status !== 307) return `status ${response.status}`;
      if (new URL(location, base).pathname !== '/en/library') return `redirects to ${location}`;
      return null;
    },
  },
  {
    path: '/workbench/library?year=2020',
    label: 'legacy workbench redirect',
    check({ response, location }) {
      if (response.status !== 308) return `status ${response.status}`;
      const target = new URL(location, base);
      if (`${target.pathname}${target.search}` !== '/en/library?year=2020') {
        return `redirects to ${location}`;
      }
      return null;
    },
  },
  {
    path: '/en/docs',
    label: 'docs canonical redirect',
    check({ response, location }) {
      if (response.status !== 307) return `status ${response.status}`;
      if (new URL(location, base).pathname !== '/en/docs/api') return `redirects to ${location}`;
      return null;
    },
  },
  {
    path: '/en/items/UNKNOWNKEY',
    label: 'missing item',
    check({ response, body }) {
      if (response.status !== 404) return `status ${response.status}`;
      if (!/404|not found/i.test(body)) return 'missing not-found page';
      return null;
    },
  },
  {
    path: '/en/authors/999999999',
    label: 'missing author',
    check({ response, body }) {
      if (response.status !== 404) return `status ${response.status}`;
      if (!/404|not found/i.test(body)) return 'missing not-found page';
      return null;
    },
  },
  {
    path: '/en/docs/unknown',
    label: 'unknown docs route',
    check({ response }) {
      if (response.status !== 404) return `status ${response.status}`;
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
      if (!body.includes('/en/library')) return 'missing localized library link';
      return null;
    },
  },
  {
    path: '/sitemap.xml',
    label: 'sitemap',
    check({ response, body }) {
      if (response.status !== 200) return `status ${response.status}`;
      if (!body.includes('/en/library')) return 'missing English library URL';
      if (/<loc>[^<]*\/(?:en|zh-CN)\/?<\/loc>/.test(body)) return 'obsolete locale root';
      if (!body.includes('/zh-CN/library')) return 'missing Chinese library URL';
      return null;
    },
  },
];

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
