#!/usr/bin/env node
/**
 * Browser smoke test for the locale-first React Router application shell.
 *
 * It drives headless Chrome through the DevTools protocol, checks that each
 * route renders meaningful content without hydration errors, and stores
 * screenshots for CI review.
 *
 * Usage:
 *   node scripts/smoke-ui.mjs --base http://127.0.0.1:3100
 *   node scripts/smoke-ui.mjs --base http://127.0.0.1:3100 --webgl
 *   node scripts/smoke-ui.mjs --base http://127.0.0.1:3100 --require-auth
 *   node scripts/smoke-ui.mjs --base http://127.0.0.1:3100 --artifacts artifacts/ui-smoke
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import { JOURNAL_META } from '../web-mui/lib/journal-meta.js';

const args = process.argv.slice(2);

function arg(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const base = arg('base', 'http://127.0.0.1:3100').replace(/\/$/, '');
const artifactDir = arg('artifacts', '');
const requireAuth = args.includes('--require-auth');
const webgl = args.includes('--webgl');
const timeoutMs = Number(arg('timeout', '45000'));
const testKey =
  process.env.OTERO_TEST_WALLET_KEY ||
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findChrome() {
  const candidates = [
    process.env.CHROME,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'google-chrome',
    'chromium',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate.includes('/') && !existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['--version'], { stdio: 'ignore' });
    if (probe.status === 0) return candidate;
  }
  throw new Error('Chrome/Chromium not found; set CHROME to the browser binary');
}

async function waitForJson(url, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch (error) {
      lastError = error;
    }
    await sleep(200);
  }
  throw new Error(`timed out waiting for ${url}: ${lastError?.message || 'no response'}`);
}

async function waitForFile(file, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (existsSync(file)) return readFileSync(file, 'utf8');
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${file}`);
}

async function login() {
  try {
    const account = privateKeyToAccount(testKey);
    const nonceResponse = await fetch(
      `${base}/api/auth/nonce?address=${encodeURIComponent(account.address)}`,
    );
    const nonce = await nonceResponse.json();
    if (!nonce?.message || !nonce?.nonce) {
      throw new Error(`nonce failed: ${nonceResponse.status}`);
    }
    const signature = await account.signMessage({ message: nonce.message });
    const verifyResponse = await fetch(`${base}/api/auth/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        address: account.address,
        nonce: nonce.nonce,
        signature,
      }),
    });
    const verified = await verifyResponse.json();
    if (!verifyResponse.ok || !verified?.token) {
      throw new Error(`verify failed: ${verifyResponse.status}`);
    }
    return { address: account.address, token: verified.token, role: verified.role };
  } catch (error) {
    if (requireAuth) throw error;
    console.log(`login skipped: ${error.message}`);
    return null;
  }
}

class CDP {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      for (const listener of this.listeners.get(message.method) || []) {
        listener(message.params);
      }
    });
  }

  static async connect(url) {
    const socket = new globalThis.WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    return new CDP(socket);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) || [];
    listeners.push(listener);
    this.listeners.set(method, listeners);
  }

  close() {
    this.socket.close();
  }
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text || 'evaluate failed');
  }
  return result.result?.value;
}

async function waitForUrl(cdp, url, timeout = 15_000) {
  const expected = new URL(url);
  const target = `${expected.pathname}${expected.search}`;
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const current = await evaluate(cdp, 'document.location.href');
    if (current) {
      const parsed = new URL(current);
      if (`${parsed.pathname}${parsed.search}` === target) return;
    }
    await sleep(100);
  }
  throw new Error(`navigation to ${url} did not commit`);
}

async function publicData(endpoint) {
  const response = await fetch(`${base}/api/open/v1/${endpoint}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  assert.ok(response.ok, `${endpoint}: HTTP ${response.status}`);
  return response.json();
}

async function browserFixtures(cdp, session) {
  await publicData('scopes');
  const { journals } = await publicData('journals?scope=ais');
  const { items } = await publicData('articles?scope=ais&pageSize=8');
  const overview = await publicData('stats/overview?scope=ais');
  const years = await publicData('stats/timeline?scope=ais');
  const sample = items.find((item) => item.creators?.[0]?.id) || items[0];
  const records = items.length
    ? items
    : [
        {
          key: 'UITEST01',
          itemType: 'journalArticle',
          fields: { title: 'Literature review', publicationTitle: journals[0].name, date: '2026' },
          creators: [],
        },
      ];
  const creator = sample?.creators?.[0];
  const journalGate = Promise.withResolvers();
  const doi = '10.1234/ui-proof';
  const leafHash = createHash('sha256').update(doi).digest('hex');
  const rankedAuthor = { id: 2, name: 'Author B', paperCount: 15 };
  const data = new Map([
    ['/api/auth/me', { address: `0x${'1'.repeat(40)}`, canEdit: true, role: 'admin' }],
    ['/api/journals', { journals }],
    ['/api/collections', { collections: [{ key: 'READING1', name: 'Reading list' }] }],
    [
      '/api/authors/graph',
      {
        nodes: [
          { id: 1, name: 'Author A', paperCount: 11 },
          { id: 2, name: 'Author B', paperCount: 15 },
        ],
        edges: [{ source: 1, target: 2, weight: 1 }],
        meta: { nodeCount: 2, edgeCount: 1 },
      },
    ],
    [
      '/api/admin/reconcile',
      {
        summary: { dbReferences: 0, r2Objects: 1, orphanInR2: 1, missingInR2: 0 },
        missingInR2: [],
        orphanInR2: [{ name: 'sample.pdf', size: 1024 }],
        timestamp: '2026-01-01T00:00:00Z',
      },
    ],
    ['/api/items', { items: records, total: records.length, page: 1, totalPages: 1 }],
    ['/api/items/keys', { keys: records.map((record) => record.key) }],
    [
      '/api/stats/overview',
      { ...overview, totalCreators: overview.totalAuthors, withAttachment: overview.withPdf },
    ],
    ['/api/stats/years', years],
    [
      '/api/stats/journals',
      {
        journals: journals.map((journal, index) => ({
          ...journal,
          years: [
            { year: 2024, count: 10 + index },
            { year: 2025, count: 15 + index },
          ],
          withPdf: 10,
          withFullText: 5,
          itemCount: 25 + index * 2,
        })),
      },
    ],
    [
      '/api/stats/doi-coverage/breakdown',
      {
        journals: [
          {
            name: journals[0].name,
            target: 10,
            collected: 9,
            missing: 1,
            coveragePct: 90,
            years: [{ year: 2025, collected: 9, missing: 1 }],
          },
        ],
      },
    ],
    ['/api/stats/doi-coverage/missing', { total: 1, dois: [doi] }],
    [
      '/api/authors/analytics',
      {
        authorTotal: 1,
        topAuthors: [rankedAuthor],
        journalCores: [{ journal: journals[0].name, authors: [rankedAuthor] }],
        creatorTypes: [{ type: 'author', count: 15 }],
        papersPerAuthor: [{ id: '10-19', count: 1 }],
        collabSize: [{ id: '1', count: 15 }],
      },
    ],
    [
      '/api/stats/item-types',
      { itemTypes: [{ itemType: 'journalArticle', count: records.length }] },
    ],
    ['/api/stats/fulltext', { counts: { done: records.length } }],
    [
      '/api/stats/doi-coverage',
      { targetOnly: 1, intersection: 8, collectedOnly: 1, targetTotal: 9, coveragePct: 88.9 },
    ],
    ['/api/merkle/root', { root: leafHash, leafCount: 1 }],
    [
      '/api/merkle/exists',
      {
        exists: true,
        doi,
        root: leafHash,
        proof: { doi, leafHash, root: leafHash, siblings: [], path: [] },
      },
    ],
    [
      '/api/admin/status',
      {
        postgres: {
          status: 'connected',
          database: { name: 'Fixture' },
          connection: {},
          server: {},
        },
        r2: { status: 'disabled' },
        statistics: {},
        config: {},
      },
    ],
    ['/api/admin/duplicates', { duplicateDois: [], duplicateTitles: [], summary: {} }],
    ['/api/activity/client', {}],
  ]);
  if (creator?.id)
    data.set(`/api/authors/${creator.id}`, {
      name: [creator.lastName, creator.firstName].filter(Boolean).join(', '),
      items: [sample],
    });
  for (const record of records) {
    const prefix = `/api/items/${record.key}`;
    data.set(prefix, {
      ...record,
      fields: { ...record.fields, abstractNote: record.fields.abstractNote || 'Sample abstract.' },
    });
    data.set(`${prefix}/attachments`, {
      attachments: [
        {
          key: 'TESTFILE',
          contentType: 'application/pdf',
          title: 'Fixture.pdf',
          path: 'Fixture.pdf',
        },
      ],
    });
    data.set(`${prefix}/fulltext`, {
      state: 'done',
      markdown: `## Introduction\n\nPreview with $x^2$.\n\n${'Example paragraph.\n\n'.repeat(16)}## References\n\nExample citation.`,
      plainText: 'Unformatted fallback',
    });
    data.set(`${prefix}/fulltext/structure`, {
      outline: [
        { id: 1, text: 'Introduction', level: 2 },
        { id: 2, text: 'Unmatched heading', level: 2 },
        { id: 3, text: 'References', level: 2 },
      ],
    });
    data.set(`${prefix}/export`, '@article{fixture, title={Preview}}');
  }
  const batches = [];
  const errors = [];
  async function respond({ requestId, request }) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (url.origin !== new URL(base).origin)
      return cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    if (
      request.method === 'GET' &&
      (!pathname.startsWith('/api/') ||
        pathname.startsWith('/api/open/v1/') ||
        (session && pathname === '/api/auth/me'))
    ) {
      return cdp.send('Fetch.continueRequest', { requestId });
    }
    if (pathname === '/api/stats/journals' || pathname === '/api/stats/doi-coverage/breakdown')
      await journalGate.promise;
    let result = await data.get(pathname);
    if (pathname === '/api/items' && url.searchParams.get('search') === 'page-check') {
      const page = Number(url.searchParams.get('page'));
      result = { items: [records[page - 1]], total: 2, page, totalPages: 2 };
    }
    if (pathname === '/api/items' && url.searchParams.get('view') === 'library') {
      const items = result.items.map(({ key, fields, creators, resources }) => {
        const { title, date, publicationTitle, proceedingsTitle } = fields;
        return {
          key,
          fields: { title, date, publicationTitle, proceedingsTitle },
          creators,
          resources,
        };
      });
      result = { ...result, items };
    }
    if (pathname.endsWith('/export') && url.searchParams.get('format') === 'ris')
      result = 'TY  - JOUR';
    if (request.method === 'POST' && pathname === '/api/fulltext/parse-batch') {
      batches.push(request.postData);
      result = { summary: { queued: records.length } };
    } else if (
      result === undefined ||
      (request.method !== 'GET' && pathname !== '/api/activity/client')
    ) {
      errors.push(`Unexpected request ${request.method} ${pathname}`);
      return cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    }
    const text = typeof result === 'string';
    return cdp.send('Fetch.fulfillRequest', {
      requestId,
      responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: text ? 'text/plain' : 'application/json' }],
      body: Buffer.from(text ? result : JSON.stringify(result)).toString('base64'),
    });
  }
  cdp.on('Fetch.requestPaused', (params) =>
    respond(params).catch((error) => {
      if (!/Invalid InterceptionId|Invalid requestId/.test(error.message))
        errors.push(error.message);
    }),
  );
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  return { data, sample, creator, records, batches, errors, releaseJournals: journalGate.resolve };
}

async function runChecks(cdp, session) {
  const { data, sample, creator, records, batches, errors, releaseJournals } =
    await browserFixtures(cdp, session);
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) =>
    errors.push(exceptionDetails.exception?.description || exceptionDetails.text),
  );
  cdp.on('Runtime.consoleAPICalled', ({ type, args: values }) => {
    if (type === 'error')
      errors.push(values.map((value) => value.value ?? value.description).join(' '));
  });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `{
      window.glContexts = 0;
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        if (type === 'webgl2') window.glContexts++;
        return getContext.call(this, type, ...args);
      };
    }`,
  });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  const viewport = (width, height) =>
    cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
  const inspect = (expression) => evaluate(cdp, expression);
  async function until(expression, label) {
    const deadline = Date.now() + timeoutMs;
    do {
      assert.deepEqual(errors, []);
      if (await inspect(`Boolean(${expression})`)) return;
      await sleep(100);
    } while (Date.now() < deadline);
    throw new Error(`Timed out waiting for ${label}`);
  }
  function element(selector) {
    return `document.querySelector(${JSON.stringify(selector)})`;
  }
  const waitFor = (selector) => until(element(selector), selector);
  const gone = (selector) => until(`!${element(selector)}`, `close ${selector}`);
  function headingVisible(selector) {
    const bounds = `${element(selector)}?.getBoundingClientRect()`;
    return `${bounds}?.top >= ${element('.command-bar')}.getBoundingClientRect().bottom &&
      ${bounds}?.bottom <= innerHeight`;
  }
  async function click(selector) {
    await waitFor(selector);
    await inspect(`${element(selector)}.click()`);
  }
  async function press(key, keyCode) {
    for (const type of ['keyDown', 'keyUp'])
      await cdp.send('Input.dispatchKeyEvent', {
        type,
        key,
        code: key,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
      });
  }
  async function navigate(route) {
    const url = base + route;
    await cdp.send('Page.navigate', { url });
    await waitForUrl(cdp, url);
  }
  async function visit(route, selector) {
    await navigate(route);
    await waitFor(selector);
    await until(`!document.querySelector('main [aria-busy=true]')`, 'page ready');
  }
  async function capture(name) {
    if (!artifactDir) return;
    mkdirSync(artifactDir, { recursive: true });
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(artifactDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
  }
  async function checkMobileToolbar() {
    assert.deepEqual(
      await inspect(`(() => {
        const controls = Array.from(document.querySelectorAll('.command-bar :is(a,button,.current-section)'))
          .filter(node => node.getClientRects().length)
          .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        return controls.filter((node, index) => {
          const box = node.getBoundingClientRect();
          const previous = controls[index - 1]?.getBoundingClientRect();
          if (box.left < -1 || box.right > innerWidth + 1 || previous?.right > box.left + 1) return true;
          if (node.matches('.current-section')) return node.scrollWidth > node.clientWidth + 1;
          if (!node.matches('.browse-library')) return false;
          const label = document.createRange();
          label.selectNodeContents(node.querySelector('span'));
          return Array.from(label.getClientRects()).some(rect => rect.left < box.left || rect.right > box.right);
        }).map(node => node.getAttribute('aria-label') || node.textContent);
      })()`),
      [],
      'mobile toolbar controls overlap or clip their labels',
    );
  }
  async function switchShelf(code, count) {
    await click('.scope-switch');
    await click(`.scope-choice[data-scope="${code}"]`);
    await until(
      `new URLSearchParams(location.search).get('scope') === '${code}' &&
        document.querySelectorAll('.journal-book').length === ${count}`,
      `load ${code} shelf`,
    );
    await gone('.scope-menu');
  }
  async function checkGlassOverflow() {
    assert.deepEqual(
      await inspect(`(() => {
        const shadows = document.createElement('style');
        shadows.textContent = '.rail .wallet > canvas, .dock canvas, .article-preview-footer canvas { min-height: 100px; min-width: 1px; }';
        document.head.append(shadows);
        const scrollers = [document.scrollingElement, ...document.querySelectorAll('.inspector-scroll:has(.article-preview)')];
        const overflow = scrollers.filter(node => node.scrollHeight > node.clientHeight)
          .map(node => [node.className || node.tagName, node.scrollHeight - node.clientHeight]);
        shadows.remove();
        return overflow;
      })()`),
      [],
      'glass shadows must not add vertical scroll to the page or article preview',
    );
  }
  async function checkSearchField(height) {
    const field = '.browser .query';
    await waitFor(`${field}[data-glass-host] input`);
    const dimensions = await inspect(`(() => {
      const host = ${element(field)};
      const bounds = host.getBoundingClientRect();
      const filter = ${element('.filter-trigger')}?.getBoundingClientRect();
      return {
        height: host.offsetHeight,
        capsule: parseFloat(getComputedStyle(host).borderTopLeftRadius) >= host.offsetHeight / 2,
        shadow: getComputedStyle(host).boxShadow,
        canvas: !!host.querySelector(':scope > canvas'),
        gap: filter && Math.round(filter.left - bounds.right),
        aligned: !filter || (filter.height === bounds.height && filter.top === bounds.top),
        font: parseFloat(getComputedStyle(host.querySelector('input')).fontSize)
      };
    })()`);
    assert.equal(dimensions.height, height);
    assert.ok(dimensions.capsule, 'search should be a capsule');
    assert.notEqual(dimensions.shadow, 'none');
    assert.equal(dimensions.canvas, false, 'persistent search field should use CSS');
    if (dimensions.gap != null) assert.equal(dimensions.gap, 8);
    assert.ok(dimensions.aligned, 'align the filter with search');
    if (height === 48) assert.ok(dimensions.font >= 16);
    assert.ok(
      await inspect(
        `getComputedStyle(${element('.command-bar')}).backdropFilter.includes('blur(')`,
      ),
      'the command bar needs a backdrop blur',
    );
  }
  async function check(name) {
    await sleep(200);
    assert.deepEqual(errors, []);
    assert.ok(
      await inspect(
        `document.querySelector('main')?.innerText.length>20 && !/Application error|client-side exception/i.test(document.body.innerText)`,
      ),
      `${name}: missing content`,
    );
    assert.ok(
      await inspect('document.documentElement.scrollWidth<=innerWidth+1'),
      `${name}: horizontal overflow`,
    );
    assert.deepEqual(
      await inspect(`Array.from(document.querySelectorAll('input, textarea'))
        .filter(field => field.getClientRects().length && !field.closest('[aria-hidden=true]'))
        .filter(field => !field.closest('[data-glass-host], [data-slot=slider-track]')
          || !(field.labels?.length || field.getAttribute('aria-label') || field.getAttribute('aria-labelledby')))
        .map(field => field.id || field.name || field.placeholder || field.type)`),
      [],
      `${name}: visible fields require glass and an accessible name`,
    );
    assert.deepEqual(
      await inspect(`Array.from(document.querySelectorAll('.action, .tool-group, .options-trigger, .navigation [aria-current], .toc-entry[aria-current], .docs-nav [aria-current], .dock, .dock-indicator, .record[data-selected], .state .glass-symbol, .message, .filter-trigger, .scope-switch'))
        .filter(host => host.getClientRects().length && !host.hasAttribute('data-glass-host'))
        .map(host => host.className)`),
      [],
      `${name}: missing glass host`,
    );
    await capture(name);
    console.log(`PASS ${name}`);
  }
  try {
    await viewport(1440, 1000);
    await navigate('/zh-CN/dashboard/journals');
    await waitFor('main [role="status"][aria-busy="true"]');
    await until(
      `getComputedStyle(document.querySelector('.command-bar'), '::after').opacity === '1' &&
        getComputedStyle(document.querySelector('.command-bar'), '::after').height === '2px'`,
      'delayed toolbar progress',
    );
    assert.ok(
      await inspect(
        `document.querySelector('main h1') &&
          !document.querySelector('main .analysis-browser, main .journal-index') &&
          !document.querySelector('main .placeholder, main .progress-lines')`,
      ),
      'journal loading state should leave the content area clear',
    );
    await capture('app-journals-loading');
    releaseJournals();
    await waitFor('.journal-index');
    await gone('main [aria-busy=true]');
    assert.equal(
      await inspect(`getComputedStyle(document.querySelector('.command-bar'), '::after').content`),
      'none',
    );
    console.log('PASS app-journals-loading');

    const seriesCount = `document.querySelectorAll('.trend-series .action').length`;
    await until(`${seriesCount} === 5`, 'five journals selected by default');
    await click('.analysis-row [role=checkbox]');
    await until(`${seriesCount} === 4`, 'comparison checkbox');
    await click('.analysis-row .record-title');
    await waitFor('.analysis-link[href*="journal="]');
    await click('.journal-heading [role=radio]');
    await until(`${seriesCount} === 4`, 'restore comparison');
    assert.equal(await inspect(`new URLSearchParams(location.search).getAll('compare').length`), 4);
    await click('.journal-index summary');
    await waitFor('.annual-counts tbody');
    assert.equal(await inspect(`document.querySelectorAll('.annual-counts tbody td').length`), 8);
    await click('.journal-index summary');
    await check('app-journal-comparison');
    await click('.journal-disclosure');
    await waitFor('.coverage-table [aria-expanded=true]');
    await click('.coverage-table td:nth-child(4) button');
    await waitFor('.missing-doi-dialog .list button');
    await check('app-coverage-missing');
    await press('Escape', 27);
    await gone('.missing-doi-dialog');

    await visit('/en/dashboard/timeline?scope=ais', '.timeline-metrics');
    if (await inspect(`Boolean(${element('.year-row')})`)) {
      await click('.analysis-row .record-title');
      await waitFor('.analysis-line a[href*="year="]');
      const year = await inspect(`new URLSearchParams(location.search).get('year')`);
      await visit(`/en/dashboard/timeline?scope=ais&year=${year}`, '.analysis-row[data-selected]');
      assert.equal(await inspect(`${element('.analysis-row[data-selected]')}.dataset.key`), year);
      await check('app-timeline-selection');
    }
    await visit('/en/dashboard/authors/stats?scope=ais', '.author-row');
    await click('.analysis-row .record-title');
    await waitFor('.author-selection a[href*="/authors/2"]');
    await waitFor('.author-distribution [data-selected]');
    await check('app-author-ranking');
    await visit('/en/dashboard/merkle', '.merkle-view .hash-link');
    await inspect(`${element('.merkle-view input')}.focus()`);
    await cdp.send('Input.insertText', { text: 'https://doi.org/10.1234/ui-proof' });
    await click('.merkle-view button[type=submit]:enabled');
    await waitFor('.proof-summary[data-verified]');
    await click('.proof-results summary');
    await waitFor('.proof-results details[open] .proof-step');
    await check('app-doi-proof');
    const spotlight = '.spotlight input';
    const choices = '.spotlight [role=option]';
    const journals = data.get('/api/journals').journals;
    await visit('/zh-CN/search', '.search-journals');
    assert.equal(
      await inspect("document.querySelectorAll('.journal-shelf .journal-cover').length"),
      6,
    );
    await check('app-spotlight');
    await inspect(`${element(spotlight)}.focus()`);
    await cdp.send('Input.insertText', { text: 'information' });
    await waitFor(`${choices}[data-highlighted]`);
    assert.ok(
      await inspect(`${element(choices)}.matches('[data-highlighted]') &&
        ${element(choices)}.textContent.includes('在全部文献中检索')`),
      'a matching journal must not replace the default full-text action',
    );
    await inspect(`${element(spotlight)}.dispatchEvent(new KeyboardEvent('keydown',
      {key:'Enter', bubbles:true, isComposing:true}))`);
    await check('app-spotlight-matches');
    assert.equal(await inspect('location.search'), '');
    await press('Enter', 13);
    await waitFor('.search-body .record-title');
    await waitFor('.search-page .article-preview-body');
    await checkSearchField(40);
    await until(
      `new URLSearchParams(location.search).get('q') === 'information'`,
      'full-text search from Spotlight',
    );
    await click('.search-bar [data-glass-drop]');
    await waitFor(`${spotlight}:focus`);
    await until(`!new URLSearchParams(location.search).has('q')`, 'clear search URL');
    await cdp.send('Input.insertText', { text: 'I&M' });
    await waitFor(`${choices}:nth-child(2)`);
    await press('ArrowDown', 40);
    await waitFor(`${choices}:nth-child(2)[data-highlighted]`);
    await press('Enter', 13);
    await until(
      `location.pathname==='/zh-CN/library' && new URLSearchParams(location.search).get('journal')==='Information & Management'`,
      'keyboard journal search with ampersand',
    );
    await waitFor('.library-results .record-title');
    await check('app-spotlight-journal');
    await visit('/en/search', '.all-journals');
    await click('.all-journals');
    await waitFor('.journals-page .journal-count');
    await gone('main [aria-busy=true]');
    const books = await inspect(`Array.from(document.querySelectorAll('.journal-book'), book => ({
      title:book.querySelector('.journal-title').textContent,
      abbr:book.querySelector('.journal-cover text').textContent,
      journal:new URL(book.querySelector('.journal-link').href).searchParams.get('journal'),
      count:book.querySelector('.journal-count').textContent
    }))`);
    assert.deepEqual(
      books,
      JOURNAL_META.map(({ name, abbr }) => {
        const count = journals.find((journal) => journal.name === name)?.itemCount;
        return {
          title: name,
          abbr,
          journal: name,
          count: `${count.toLocaleString('en')} ${count === 1 ? 'article' : 'articles'}`,
        };
      }),
    );
    await click('.journal-menu');
    await waitFor('.journal-options a[target=_blank]');
    assert.equal(
      await inspect(`${element('.journal-options a[target=_blank]')}.href`),
      JOURNAL_META[0].homepage,
    );
    await check('app-journal-menu');
    await press('Escape', 27);
    await gone('.journal-options');
    await click('.journal-link');
    await until(
      `location.pathname==='/en/library' && new URLSearchParams(location.search).get('journal')==='MIS Quarterly'`,
      'open journal in the library',
    );
    await visit('/en/admin', '.permission-state');
    await check('anonymous-admin');
    const body = '.article-preview-body .fulltext-prose';
    await visit('/en/library', `${body} .katex`);
    assert.ok(await inspect(`${element(body)}.textContent.includes('Example citation.')`));
    assert.ok(!(await inspect(`${element(body)}.textContent.includes('Unformatted fallback')`)));
    await waitFor('.article-preview-abstract[hidden]');
    await click('.abstract-toggle');
    await waitFor('.article-preview-abstract:not([hidden])');
    await click('.abstract-toggle');
    await waitFor('.article-preview-abstract[hidden]');
    assert.ok(
      !(await inspect(element('.article-preview-footer :is(.edit-record, .pdf-action, .primary)'))),
      'anonymous view should open directly without editor, PDF, or read prompt',
    );
    await check('anonymous-library');
    const firstText = `/api/items/${records[0].key}/fulltext`;
    const formatted = data.get(firstText);
    const plainText = 'Plain text with <strong>literal markup</strong>. '.repeat(48);
    data.set(firstText, { state: 'done', markdown: null, plainText });
    await visit('/en/search?q=plain', `${body}.plain-text`);
    await checkGlassOverflow();
    assert.equal(await inspect(`${element(body)}.textContent`), plainText);
    assert.ok(!(await inspect(element(`${body} strong`))));
    assert.ok((await inspect(`document.querySelectorAll('${body} p').length`)) > 1);
    await check('app-search-plain-text');
    if (sample) {
      await click('.expand-reader');
      await waitFor('.item-fulltext .plain-text');
      await click('.return');
      await waitFor(`${body}.plain-text`);
    }
    data.set(firstText, { state: 'done', markdown: ' ', plainText: null });
    await visit('/en/library', '.article-text-status');
    await waitFor('.article-preview-body + .article-summary .article-preview-abstract');
    assert.ok(!(await inspect(element(body))));
    await check('app-library-without-full-text');
    data.set(firstText, formatted);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('otero:auth:v1',${JSON.stringify(session?.token || 'fixture')})`,
    });
    for (const [name, route, selector] of [
      ['zh-library', '/zh-CN/library', '.record-title'],
      ['app-journals', '/en/journals', '.journal-book'],
      ['app-search', '/en/search?q=blockchain', `.search-page ${body} .katex`],
      ['app-dashboard', '/en/dashboard', '.metric'],
      ['app-admin', '/en/admin', '.data-panel .status'],
      ['app-docs', '/en/docs/api', '.doc-endpoint'],
      ['app-library', '/en/library', '.record-title'],
    ]) {
      await visit(route, selector);
      await waitFor('.preferences[data-editor]');
      if (name === 'app-dashboard') {
        await waitFor('.stats-refresh time');
        await click('.analysis-heading [role=radio][aria-checked=false]');
        await until(`new URLSearchParams(location.search).get('range') === 'all'`, 'full timeline');
        await click('.analysis-disclosure summary');
        await waitFor('details[open] .resource-grid');
        const pairs =
          await inspect(`Array.from(document.querySelectorAll('.resource-grid a'), link => {
          const filters = new URL(link.href).searchParams;
          return [filters.get('hasPdf'), filters.get('hasFullText')].join('');
        }).sort()`);
        assert.deepEqual(pairs, ['00', '01', '10', '11']);
      }
      await check(name);
    }
    assert.equal(await inspect(`${element('.rail .identity')}.innerHTML.trim()`), 'Otero');
    await checkGlassOverflow();
    await checkSearchField(40);
    assert.equal(await inspect('window.glContexts'), 0, 'library opened a WebGL context on load');
    if (webgl) await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    await click('.rail-toggle');
    await waitFor('.workspace[data-collapsed=true]');
    await click('.rail-toggle');
    await waitFor('.workspace[data-collapsed=false]');
    await inspect(`${element('.library-search input')}.focus()`);
    await press('Tab', 9);
    await waitFor('.filter-trigger:focus-visible');
    assert.ok(
      await inspect(`(() => {
        const style = getComputedStyle(document.activeElement);
        return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
      })()`),
      'keyboard focus must remain visible on the filter trigger',
    );
    if (webgl) await until('window.glContexts === 1', 'warm the popup renderer on focus');
    await click('.filter-trigger');
    await waitFor('.library-filters input');
    // A morphing popover can draw its first frame directly on the panel.
    if (webgl) await waitFor('.library-filters:not([data-glass-off]) > canvas[width]');
    else await waitFor('.library-filters[data-glass-off]');
    await until(
      `Number(getComputedStyle(${element('.library-filters [data-glass-list]')}).opacity) > 0.9`,
      'show filter controls',
    );
    await inspect(`${element('.library-filters input')}.focus()`);
    await cdp.send('Input.insertText', { text: '2022' });
    await click('.library-filters button[type=submit]');
    await until("location.search.includes('year=2022')", 'filter by year');
    await gone('.library-filters');
    await gone('.filter-trigger:is([data-glass-anchor], [data-glass-ready])');
    if (webgl)
      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
    await click('.active-filters button');
    await until("!location.search.includes('year=')", 'remove year filter');
    const input = '.library-search input';
    await inspect(`${element(input)}.focus()`);
    await inspect(
      `${element(input)}.dispatchEvent(new CompositionEvent('compositionstart', {bubbles:true}))`,
    );
    await cdp.send('Input.insertText', { text: 'wen' });
    await press('Enter', 13);
    await sleep(400);
    assert.equal(await inspect('location.pathname'), '/en/library');
    assert.ok(!(await inspect("location.search.includes('search=')")), 'filter during IME input');
    await inspect(
      `${element(input)}.dispatchEvent(new CompositionEvent('compositionend', {bubbles:true}))`,
    );
    await until(`location.search.includes('search=wen')`, 'filter after composition');
    await click('.library-search [data-glass-drop]');
    await until(
      `!location.search.includes('search=') && document.activeElement === ${element(input)}`,
      'clear library filter and restore focus',
    );
    await cdp.send('Input.insertText', { text: 'blockchain' });
    await until(
      `location.search.includes('search=blockchain') && ${element(input)}.value==='blockchain'`,
      'search input',
    );
    await check('app-library-search-input');
    await press('Enter', 13);
    await until(
      "location.pathname==='/en/search' && new URLSearchParams(location.search).get('q')==='blockchain'",
      'search from library',
    );
    await visit('/en/library?search=blockchain', '.record-title');
    const target = records.at(-1).key;
    await click(`[data-key="${target}"] .record-title`);
    await waitFor(`.article-preview[data-item="${target}"] ${body} .katex`);
    assert.equal(await inspect('location.pathname'), '/en/library');
    assert.equal(await inspect(`${element('.article-preview-scroll')}.scrollTop`), 0);
    await check('app-item-detail');
    await waitFor('.article-preview-footer [role=toolbar] .export-menu');
    await inspect(`${element('.export-menu')}.focus()`);
    await press('End', 35);
    await until(`document.activeElement === ${element('.edit-record')}`, 'toolbar End');
    await press('Home', 36);
    await until(`document.activeElement === ${element('.export-menu')}`, 'toolbar Home');
    await click('.export-menu');
    await until(`${element('.export-code')}?.textContent.includes('@article')`, 'BibTeX export');
    await check('app-item-export');
    await click('.panel-dialog [role=radio]:nth-of-type(2)');
    await until(
      "document.querySelector('.export-code')?.textContent.includes('TY  - JOUR')",
      'RIS export',
    );
    await click('.panel-dialog .dismiss');
    await gone('.panel-dialog');
    if (sample) {
      await inspect("document.querySelector('.library-results').scrollTo(0,180)");
      const scrollTop = await inspect("document.querySelector('.library-results').scrollTop");
      await click('.abstract-toggle');
      await click('.article-preview-footer .toc-menu');
      await click('[role=menuitem]:last-child');
      const reader = element('.article-preview-scroll');
      await until(`${reader}.scrollTop > 0 && scrollY === 0`, 'inline outline navigation');
      const readerTop = await inspect(`${reader}.scrollTop`);
      await click('.expand-reader');
      await waitFor('.item-header');
      await click('.metadata-toggle');
      await waitFor('.metadata-toggle[aria-expanded=true]');
      await click('.return');
      await waitFor(`.article-preview[data-item="${target}"] ${body} .katex`);
      await waitFor('.abstract-toggle[aria-expanded=true]');
      await until(
        `location.search.includes('search=blockchain') &&
          Math.abs(document.querySelector('.library-results').scrollTop - ${scrollTop})<2 &&
          Math.abs(${reader}.scrollTop - ${readerTop})<2`,
        'return to the selected article and both scroll positions',
      );
      await check('app-library-return');
    }
    await click('.article-preview-footer .edit-record');
    await waitFor('.editor-form');
    await check('app-item-edit');
    const field = '.editor-input input';
    await inspect(`${element(field)}.select()`);
    await cdp.send('Input.insertText', { text: 'Draft only' });
    await waitFor('.editor-dirty');
    await click('.rail a[href^="/en/journals?"]');
    await viewport(390, 844);
    await waitFor('.inspector-bar button[aria-label="Back"]');
    assert.equal(await inspect(`${element(field)}.value`), 'Draft only');
    await check('app-mobile-draft');
    assert.ok(
      await inspect(`Array.from(document.querySelectorAll('.editor-form input, .editor-form button, .editor-form textarea'))
        .every(field => field.getBoundingClientRect().right <= innerWidth + 1)`),
      'mobile metadata controls extend beyond the inspector',
    );
    await viewport(1440, 1000);
    await waitFor('.inspector-bar button[aria-label="Close"]');
    assert.equal(await inspect(`${element(field)}.value`), 'Draft only');
    await click('.editor-actions [title="Cancel"]');
    await gone('.editor-dirty');
    await click('.scope-switch');
    await waitFor('.scope-menu [role=menuitemradio][aria-checked=true]');
    assert.ok(await inspect("document.querySelectorAll('.scope-choice').length >= 5"));
    await check('app-scope-menu');
    await press('Escape', 27);
    await gone('.scope-menu');
    await click('.inspector-bar button');
    await gone('.editor-form');
    const firstTab = '.segments [role=radio]:first-of-type';
    const secondTab = '.segments [role=radio]:nth-of-type(2)';
    await visit('/en/admin/duplicates', `${firstTab}[aria-checked=true]`);
    await click(secondTab);
    await waitFor(`${secondTab}[aria-checked=true]`);
    await waitFor('input[placeholder="Author last name"]');
    await waitFor('input[placeholder="Title"]');
    await check('app-admin-duplicates-tabs');
    await inspect(`${element(secondTab)}.focus()`);
    await press('ArrowLeft', 37);
    await waitFor(`${firstTab}[aria-checked=true]`);
    const checkbox = '.tick [role=checkbox]';
    if (webgl) await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    await visit('/en/admin/reconcile', checkbox);
    await click(checkbox);
    await waitFor(`${checkbox}[aria-checked=true]`);
    if (webgl) await waitFor(`${checkbox} > canvas[width]`);
    else
      assert.ok(
        await inspect(`getComputedStyle(${element(checkbox)},'::after').content !== 'none'`),
        'missing checkmark without WebGL',
      );
    await check('app-reconcile-checkbox');
    await viewport(390, 844);
    const darkFeatures = [
      { name: 'prefers-reduced-motion', value: 'reduce' },
      { name: 'prefers-color-scheme', value: 'dark' },
    ];
    await cdp.send('Emulation.setEmulatedMedia', { features: darkFeatures });
    await visit('/zh-CN/journals', 'html.dark .journal-book');
    assert.equal(
      await inspect(
        `getComputedStyle(${element('.journal-shelf')}).gridTemplateColumns.split(' ').length`,
      ),
      2,
    );
    await check('app-mobile-bookshelf');
    await viewport(360, 810);
    await visit('/en/journals?scope=all', '.browse-library');
    await checkMobileToolbar();
    await switchShelf('utd24', 24);
    await check('app-mobile-scope');
    await switchShelf('ais', 11);
    await viewport(390, 844);
    await visit('/en/search', 'html.dark .spotlight input');
    await waitFor('.preferences[data-editor]');
    await inspect(`${element(spotlight)}.focus()`);
    await cdp.send('Input.insertText', { text: 'MISQ' });
    await waitFor(`${choices}:nth-child(2)`);
    await check('app-mobile-spotlight');
    await press('Escape', 27);
    await gone(choices);
    await until(`${element(spotlight)}.value===''`, 'dismiss search suggestions');
    await visit('/en/library', 'html.dark .record-title');
    await checkSearchField(48);
    await click('.filter-trigger');
    await waitFor('.library-filters input');
    await waitFor('.library-filters[data-glass-off]');
    assert.equal(await inspect('window.glContexts'), 0, 'mobile filter attempted WebGL');
    for (const feature of [
      { name: 'prefers-contrast', value: 'more' },
      { name: 'prefers-reduced-transparency', value: 'reduce' },
    ]) {
      await cdp.send('Emulation.setEmulatedMedia', { features: [...darkFeatures, feature] });
      await until(
        `(() => {
        const trigger = ${element('.filter-trigger svg')};
        const panel = ${element('.library-filters')};
        return getComputedStyle(trigger).opacity === '1' &&
          getComputedStyle(trigger.parentElement).filter === 'none' &&
          getComputedStyle(panel).backgroundColor === getComputedStyle(document.body).backgroundColor &&
          getComputedStyle(panel.querySelector('canvas')).visibility === 'hidden';
      })()`,
        feature.name,
      );
    }
    await cdp.send('Emulation.setEmulatedMedia', { features: darkFeatures });
    await click('.library-filters [role=combobox]');
    await waitFor('[data-glass-popup][data-glass-off] [role=option]');
    for (const selector of ['.library-filters h2', '[role=option]']) {
      assert.ok(
        await inspect(
          `getComputedStyle(${element(selector)}).color === getComputedStyle(document.body).color`,
        ),
        `${selector} needs dark-mode text`,
      );
    }
    await check('app-mobile-dark-journals');
    await visit('/en/docs/api?scope=all', '.docs-nav');
    await waitFor('.preferences[data-editor]');
    await inspect(
      `${element('.workspace-body')}.scrollTo(0, document.querySelector('.workspace-body').scrollHeight)`,
    );
    await waitFor('.docs-nav [href="#endpoint-skill"][aria-current=location]');
    await click('.docs-nav [href="#api-filters"]');
    await waitFor('.docs-nav [href="#api-filters"][aria-current=location]');
    await until(headingVisible('#api-filters'), 'mobile docs anchor');
    assert.ok(
      await inspect(`${element('#endpoint-articles .code')}.textContent.includes('scope=all')`),
    );
    await check('app-mobile-docs');
    await visit('/en/dashboard/journals?scope=ais&compare=', '.analysis-choose');
    await gone('.trend-series .action');
    await click('.analysis-choose');
    await waitFor('.analysis-picker .analysis-row');
    await click('.analysis-picker .record-title');
    await gone('.analysis-picker');
    await waitFor('.analysis-link');
    await check('app-mobile-journal-detail');
    await visit('/en/dashboard/authors', '[aria-label="Network filters"]');
    await waitFor('.graph-zoom-readout');
    assert.match(await inspect(`${element('.graph-zoom-readout')}.textContent`), /^\d+%$/);
    assert.ok(
      await inspect(
        `getComputedStyle(${element('.graph-zoom-readout')}).color === getComputedStyle(document.body).color`,
      ),
      'graph zoom needs dark-mode text',
    );
    await check('app-mobile-dark-network');
    const authorSearch = '.graph-search input[role=combobox]';
    await inspect(`${element(authorSearch)}.focus()`);
    await cdp.send('Input.insertText', { text: 'Author' });
    await waitFor('.graph-result');
    await press('ArrowDown', 40);
    await press('ArrowDown', 40);
    await until(
      `${element('.graph-result[aria-selected=true]')}?.textContent.includes('Author B')`,
      'keyboard author selection',
    );
    await press('Escape', 27);
    await gone('.graph-results');
    await press('ArrowUp', 38);
    await press('Enter', 13);
    await waitFor('.graph-detail[aria-label="Author B"]');
    await until(`new URLSearchParams(location.search).get('node') === '2'`, 'share selected node');
    await gone('.graph-results');
    await click('[aria-label="Network filters"]');
    const range = '.graph-options [role=slider]';
    await waitFor(range);
    await inspect(`${element(range)}.focus()`);
    await press('ArrowRight', 39);
    await until(`${element(range)}.value === '11'`, 'keyboard slider change');
    assert.ok(
      await inspect(
        `getComputedStyle(${element('[data-slot=slider-thumb]')},'::after').content !== 'none'`,
      ),
      'missing slider thumb on mobile',
    );
    await check('app-mobile-graph-filters');
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await viewport(1440, 1000);
    if (records.length >= 2) {
      await visit('/en/library?search=page-check', '.load-more .action');
      await click('.load-more .action');
      const lastRow = `[data-key="${records[1].key}"]`;
      await click(`${lastRow} .record-title`);
      const preview = `.article-preview[data-item="${records[1].key}"]`;
      await waitFor(preview);
      await click('.filter-trigger');
      await click('.library-filters button[type=submit]');
      await gone('.library-filters');
      await click(`${preview} .expand-reader`);
      await waitFor('.item-header');
      await click('.return');
      await waitFor(`${lastRow}[data-selected]`);
      await waitFor(preview);
      await check('app-library-page-return');
    }
    if (sample) {
      const textPath = `/api/items/${sample.key}/fulltext`;
      const structurePath = `${textPath}/structure`;
      const originalText = data.get(textPath);
      const originalStructure = data.get(structurePath);
      const delayedStructure = Promise.withResolvers();
      data.set(structurePath, delayedStructure.promise);
      data.set(textPath, {
        ...originalText,
        markdown: `${originalText.markdown}\n\n${'Additional text.\n\n'.repeat(24)}## Appendix A\n\n## The X-Model\n\nFinal paragraph.`,
      });
      await navigate(`/zh-CN/items/${sample.key}`);
      await waitFor('.item-fulltext #the-x-model');
      delayedStructure.resolve({
        ...originalStructure,
        outline: [
          ...originalStructure.outline,
          { id: 4, text: 'Appendix A', level: 2 },
          { id: 5, text: 'The X-Model', level: 2 },
        ],
        references: [{ id: 'r1', text: 'Smith, A. 2020. Example reference.' }],
      });
      for (const [id, target] of [
        [5, '#the-x-model'],
        [4, '#appendix-a'],
        [1, '#introduction'],
        [3, '#references'],
      ]) {
        const entry = `.toc-entry[data-toc-id="${id}"]`;
        await click(entry);
        await until(
          `${headingVisible(target)} && ${element(`${entry}[aria-current="location"]`)}`,
          `outline scroll and highlight ${target} after late structure`,
        );
      }
      await check('app-reader-late-outline');
      data.set(textPath, originalText);
      data.set(structurePath, originalStructure);
      const chatKey = JSON.stringify(`otero.chat.${sample.key}`);
      await inspect(
        `localStorage.setItem(${chatKey},JSON.stringify([{id:'smoke-1',role:'user',parts:[{type:'text',text:'smoke test'}]}]))`,
      );
      await visit(`/en/items/${sample.key}`, '.item-header h1');
      assert.equal(await inspect(`${element('.item-header h1')}.textContent`), sample.fields.title);
      await check('app-item');
      await click('.chat-launcher');
      await waitFor('.chat-message[data-role=user][data-glass-host] .chat-message-body');
      await waitFor('.chat-input[aria-label="Ask about this paper"]');
      await check('app-item-chat-history');
      const clear = '.chat-header-actions button[title="Clear conversation"]';
      const alert = '[role=alertdialog]';
      await click(clear);
      await waitFor(alert);
      await check('app-item-chat-confirm');
      await press('Escape', 27);
      await gone(alert);
      await click(clear);
      await click(`${alert} button`);
      await gone(alert);
      assert.ok(
        await inspect(`localStorage.getItem(${chatKey}).includes('smoke test')`),
        'cancelling removed conversation',
      );
      if (creator?.id) {
        await visit(`/en/authors/${creator.id}`, '.author-profile h1');
        await check('app-author');
      }
      await viewport(360, 810);
      await visit(`/en/items/${sample.key}`, '.toc-menu');
      await checkMobileToolbar();
      assert.ok(
        await inspect(
          `${element('.scope-switch .scope-folder')}.getBoundingClientRect().width > 0`,
        ),
        'mobile reader scope button needs a visible icon',
      );
      await viewport(390, 844);
      await click('.toc-menu');
      await waitFor('[role=menuitem]');
      assert.equal(await inspect(`document.querySelectorAll('[role=menuitem]').length`), 2);
      await click('[role=menuitem]:last-child');
      await until(`scrollY > 0 && ${headingVisible('#references')}`, 'mobile outline navigation');
      await check('app-mobile-outline');
      await visit(`/zh-CN/items/${sample.key}`, '.chat-launcher');
      await click('.chat-launcher');
      await waitFor('.chat-sheet .chat-input[aria-label="向论文助手提问"]');
      await until(
        `${element('.chat-sheet .chat-message-meta')}?.textContent.includes('你')`,
        'Chinese chat label',
      );
      assert.ok(
        await inspect(
          `getComputedStyle(${element('.chat-sheet .chat-frame')}).backgroundColor === getComputedStyle(document.body).backgroundColor`,
        ),
        'mobile chat needs an opaque reading surface',
      );
      await check('app-mobile-chat-zh');
    } else console.log('SKIP reader and author routes (no public record)');
    await viewport(440, 956);
    await visit('/en/library', '.record-title');
    await waitFor('.library-options');
    assert.ok(
      await inspect(`(() => {
        const dock = document.querySelector('.dock').getBoundingClientRect();
        const links = Array.from(document.querySelectorAll('.dock-item'));
        return dock.left > 0 && dock.right < innerWidth && dock.bottom < innerHeight &&
          links.length === 4 && links.every(link => link.offsetHeight >= 44 && link.offsetWidth >= 44);
      })()`),
      'floating navigation needs space around the glass and four touch targets',
    );
    assert.equal(await inspect('window.glContexts'), 0, 'mobile library attempted WebGL');
    assert.ok(
      await inspect(
        `matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)').matches ||
        getComputedStyle(${element('.dock')}).backdropFilter.includes('blur(')`,
      ),
      'the navigation needs a CSS blur on mobile',
    );
    await inspect(`new Promise((resolve) => {
      const results = ${element('.library-results')};
      let frames = 0;
      const scrollToEnd = () => {
        results.scrollTop = results.scrollHeight;
        if (++frames < 3) requestAnimationFrame(scrollToEnd);
        else resolve();
      };
      scrollToEnd();
    })`);
    assert.ok(
      await inspect(
        `${element('.library-list .list > :last-child .record')}.getBoundingClientRect().bottom <= ${element('.dock')}.getBoundingClientRect().top`,
      ),
      'the last article must scroll clear of the floating navigation',
    );
    await inspect(`${element('.library-results')}.scrollTop = 0`);
    for (const section of ['journals', 'search', 'library']) {
      const link = `.dock a[href^="/en/${section}?"]`;
      await click(link);
      await waitFor(`${link}[aria-current="page"]`);
      await until(
        `Math.abs(${element(link)}.getBoundingClientRect().left - ${element('.dock-indicator')}.getBoundingClientRect().left) < 1`,
        `glass selection for ${section}`,
      );
    }
    await waitFor('.library-results .record-title');
    await click('.dock button');
    await waitFor('.navigator .navigation');
    await waitFor('.dock button[data-selected][aria-expanded="true"]');
    await check('app-mobile-more');
    await click('.navigator header button');
    await gone('.navigator');
    await waitFor('.dock a[data-selected][aria-current="page"]');
    await viewport(390, 844);
    await check('app-mobile-library');
    await checkGlassOverflow();
    await click('.record-title');
    await waitFor(`${body} .katex`);
    assert.equal(await inspect('location.pathname'), '/en/library');
    assert.equal(await inspect(`${element('.dock')}.getClientRects().length`), 0);
    await check('app-mobile-preview');
    await checkGlassOverflow();
    await click('.inspector-bar button');
    await gone('.article-preview');
    await click('.library-options');
    await waitFor('[role=menuitem]');
    await inspect(
      "Array.from(document.querySelectorAll('[role=menuitem]')).find(item=>item.textContent.includes('Batch parse full text')).click()",
    );
    const slider = '[role=alertdialog] [role=slider]';
    await waitFor(slider);
    assert.equal(batches.length, 0);
    await check('app-mobile-confirm');
    await inspect(`${element(slider)}.focus()`);
    await press('End', 35);
    await waitFor(`${slider}[aria-valuetext="Request complete"]`);
    assert.equal(batches.length, 1);
    assert.deepEqual(
      JSON.parse(batches[0]).keys,
      records.map((record) => record.key),
    );
    await check('app-mobile-confirm-success');
  } catch (error) {
    await capture('failure');
    throw error;
  }
}

async function main() {
  const session = requireAuth ? await login() : null;
  console.log(
    `UI smoke: ${session ? 'verified wallet' : 'local role fixture'}, simulated private data and mutations`,
  );
  const chromePath = findChrome();
  const profile = mkdtempSync(path.join(tmpdir(), 'otero-chrome-'));
  const chromeStderr = [];
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--no-sandbox',
      ...(webgl
        ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
        : ['--disable-gpu', '--disable-webgl']),
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  chrome.stderr.on('data', (chunk) => chromeStderr.push(chunk.toString()));

  chrome.once('close', () => {
    rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch((error) =>
      console.warn(`Could not clean up Chrome profile ${profile}: ${error.message}`),
    );
  });
  const cleanup = () => {
    try {
      chrome.kill('SIGTERM');
    } catch {}
  };
  process.on('exit', cleanup);

  try {
    const activePort = await waitForFile(path.join(profile, 'DevToolsActivePort'));
    const debugPort = activePort.split('\n')[0].trim();
    await waitForJson(`http://127.0.0.1:${debugPort}/json/version`);
    const targetResponse = await fetch(
      `http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent('about:blank')}`,
      { method: 'PUT' },
    );
    const target = await targetResponse.json();
    const cdp = await CDP.connect(target.webSocketDebuggerUrl);

    try {
      await runChecks(cdp, session);
      console.log('UI smoke: OK');
    } finally {
      cdp.close();
    }
  } catch (error) {
    if (!chrome.pid || chrome.exitCode != null) console.error(chromeStderr.join('').slice(-1500));
    throw error;
  } finally {
    cleanup();
  }
}

main().catch((error) => {
  console.error('UI smoke failed', error);
  process.exitCode = 1;
});
