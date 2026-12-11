#!/usr/bin/env node
/**
 * Browser smoke test for the public Next site and the workbench bridge.
 *
 * It drives headless Chrome through the DevTools protocol, checks that each
 * route renders meaningful content without hydration errors, and stores
 * screenshots for CI review.
 *
 * Usage:
 *   node scripts/smoke-ui.mjs --base http://127.0.0.1:3100
 *   node scripts/smoke-ui.mjs --base http://127.0.0.1:3100 --require-auth
 *   node scripts/smoke-ui.mjs --base http://127.0.0.1:3100 --artifacts artifacts/ui-smoke
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';

const args = process.argv.slice(2);

function arg(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const base = arg('base', 'http://127.0.0.1:3100').replace(/\/$/, '');
const artifactDir = arg('artifacts', '');
const requireAuth = args.includes('--require-auth');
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

async function waitForText(cdp, predicate, timeout = timeoutMs) {
  const deadline = Date.now() + timeout;
  let text = '';
  while (Date.now() < deadline) {
    text = await evaluate(cdp, 'document.body ? document.body.innerText : ""');
    if (text && predicate(text)) return text;
    await sleep(400);
  }
  return text;
}

async function typeInto(cdp, selector, text) {
  const focused = await evaluate(
    cdp,
    `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return false;
      element.focus();
      return true;
    })()`,
  );
  if (!focused) return null;
  await cdp.send('Input.insertText', { text });
  await sleep(1_000);
  return evaluate(cdp, `document.querySelector(${JSON.stringify(selector)})?.value ?? null`);
}

function saveScreenshot(data, name) {
  if (!artifactDir) return;
  mkdirSync(artifactDir, { recursive: true });
  writeFileSync(path.join(artifactDir, `${name}.png`), Buffer.from(data, 'base64'));
}

async function getFixtureItem() {
  try {
    const response = await fetch(`${base}/api/items?pageSize=1`);
    if (!response.ok) return null;
    const payload = await response.json();
    const key = payload?.items?.[0]?.key;
    if (!key) return null;
    const detailResponse = await fetch(`${base}/api/items/${key}`);
    if (!detailResponse.ok) {
      return { key, title: null, authorID: null, authorName: null, authorLastName: null };
    }
    const detail = await detailResponse.json();
    const creator = detail?.creators?.[0];
    return {
      key,
      title: detail?.fields?.title || null,
      authorID: creator?.id || null,
      authorName: [creator?.firstName, creator?.lastName].filter(Boolean).join(' ') || null,
      authorLastName: creator?.lastName || creator?.firstName || null,
    };
  } catch {
    return null;
  }
}

async function main() {
  const session = await login();
  if (session) console.log(`login: ${session.address} role=${session.role || '?'}`);
  else console.log('login: anonymous');

  const chromePath = findChrome();
  const profile = mkdtempSync(path.join(tmpdir(), 'otero-chrome-'));
  const chromeStderr = [];
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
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

    let exceptions = [];
    let consoleErrors = [];
    cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
      exceptions.push(
        exceptionDetails.exception?.description || exceptionDetails.text || 'unknown exception',
      );
    });
    cdp.on('Runtime.consoleAPICalled', ({ type, args: values }) => {
      if (type !== 'error') return;
      consoleErrors.push(
        values
          .map((value) => value.value ?? value.description ?? '')
          .filter(Boolean)
          .join(' ')
          .slice(0, 1000),
      );
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    await cdp.send('Page.navigate', { url: `${base}/` });
    await waitForUrl(cdp, `${base}/`);
    await waitForText(cdp, (text) => /Otero/.test(text) && text.length > 200, 15_000);
    if (session) {
      await evaluate(
        cdp,
        `localStorage.setItem('otero:auth:v1', ${JSON.stringify(session.token)}); true`,
      );
    }

    const viewport = (width, height, mobile = false) =>
      cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile,
      });

    const routes = [
      {
        name: 'home',
        path: '/',
        expect: (text) => /Otero/.test(text) && text.length > 200,
      },
      {
        name: 'public-library',
        path: '/library',
        expect: (text) => /Library|Articles|items/i.test(text) && text.length > 200,
      },
      {
        name: 'public-search',
        path: '/search?q=blockchain',
        expect: (text) => /blockchain|Search|result/i.test(text) && text.length > 150,
      },
      {
        name: 'public-docs',
        path: '/docs/api',
        expect: (text) => /API|endpoint|Open/i.test(text) && text.length > 200,
      },
      {
        name: 'workbench-library',
        path: '/workbench/library',
        expect: (text) =>
          /All items/.test(text) && (/No items yet/.test(text) || text.length > 1200),
        screenshot: true,
      },
      {
        name: 'workbench-journals',
        path: '/workbench/journals',
        expect: (text) => /MIS Quarterly/.test(text) && text.length > 500,
      },
      {
        name: 'workbench-search',
        path: '/workbench/search?q=blockchain',
        expect: (text) => /No items found|blockchain/i.test(text) && /Search|result/i.test(text),
      },
      {
        name: 'workbench-dashboard',
        path: '/workbench/dashboard',
        expect: (text) =>
          /Overview/.test(text) && /AIS Basket coverage/.test(text) && text.length > 300,
        screenshot: true,
      },
      {
        name: 'workbench-admin',
        path: '/workbench/admin',
        expect: (text) => /Database & storage/.test(text) && text.length > 200,
        screenshot: true,
      },
      {
        name: 'workbench-docs',
        path: '/workbench/docs/api',
        expect: (text) => /API|endpoint/i.test(text) && text.length > 200,
      },
    ];

    let failed = 0;
    for (const route of routes) {
      exceptions = [];
      consoleErrors = [];
      await viewport(1440, 1000);
      await cdp.send('Page.navigate', { url: `${base}${route.path}` });
      await waitForUrl(cdp, `${base}${route.path}`);
      const text = await waitForText(cdp, route.expect);
      const bodyOk = route.expect(text);
      const applicationError = /Application error|client-side exception/i.test(text);
      const fatalExceptions = exceptions.filter(
        (error) => !/ResizeObserver loop|Failed to fetch|401|403/i.test(error),
      );
      const relevantConsole = consoleErrors.filter(
        (error) => !/Failed to load resource|401|403|Manifest/i.test(error),
      );
      const ok = bodyOk && !applicationError && fatalExceptions.length === 0;
      if (!ok) failed++;
      console.log(
        `${ok ? 'PASS' : 'FAIL'} ${route.name} ${route.path} chars=${text.length}` +
          (applicationError ? ' APPLICATION_ERROR' : ''),
      );
      if (!bodyOk) {
        console.log(`  text: ${text.replace(/\s+/g, ' ').slice(0, 350)}`);
      }
      for (const error of fatalExceptions.slice(0, 3)) {
        const limit = /Hydration failed/.test(error) ? 8_000 : 900;
        console.log(`  exception: ${error.replace(/\s+/g, ' ').slice(0, limit)}`);
      }
      for (const error of relevantConsole.slice(0, 3)) {
        console.log(`  console: ${error.replace(/\s+/g, ' ').slice(0, 500)}`);
      }
      if (route.screenshot || !ok) {
        try {
          const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
          saveScreenshot(shot.data, route.name);
        } catch {}
      }
    }

    exceptions = [];
    consoleErrors = [];
    await viewport(1440, 1000);
    await cdp.send('Page.navigate', { url: `${base}/workbench/library` });
    await waitForUrl(cdp, `${base}/workbench/library`);
    await waitForText(cdp, (value) => value.length > 500);
    const typed = await typeInto(cdp, 'input[placeholder*="Search title"]', 'blockchain');
    const interactiveOk = typed === 'blockchain' && exceptions.length === 0;
    if (!interactiveOk) failed++;
    console.log(
      `${interactiveOk ? 'PASS' : 'FAIL'} workbench-search-input value=${JSON.stringify(typed)}`,
    );
    for (const error of exceptions.slice(0, 2)) {
      console.log(`  exception: ${error.replace(/\s+/g, ' ').slice(0, 900)}`);
    }

    const fixture = await getFixtureItem();
    if (fixture?.key) {
      exceptions = [];
      consoleErrors = [];
      await viewport(1440, 1000);
      await cdp.send('Page.navigate', { url: `${base}/workbench/items/${fixture.key}` });
      await waitForUrl(cdp, `${base}/workbench/items/${fixture.key}`);
      const text = await waitForText(
        cdp,
        (value) => value.length > 300 && (!fixture.title || value.includes(fixture.title)),
      );
      const contentOk = !fixture.title || text.includes(fixture.title);
      const ok =
        !/Application error|client-side exception/i.test(text) &&
        contentOk &&
        exceptions.length === 0 &&
        text.length > 300;
      if (!ok) failed++;
      console.log(
        `${ok ? 'PASS' : 'FAIL'} workbench-item /workbench/items/${fixture.key} chars=${text.length}`,
      );
      for (const error of exceptions.slice(0, 2)) {
        console.log(`  exception: ${error.replace(/\s+/g, ' ').slice(0, 900)}`);
      }
      try {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        saveScreenshot(shot.data, 'workbench-item');
      } catch {}
    } else {
      console.log('SKIP workbench-item (no item in the seeded database)');
    }

    if (fixture?.authorID) {
      exceptions = [];
      consoleErrors = [];
      await viewport(1440, 1000);
      const authorPath = `/workbench/authors/${fixture.authorID}`;
      await cdp.send('Page.navigate', { url: `${base}${authorPath}` });
      await waitForUrl(cdp, `${base}${authorPath}`);
      const text = await waitForText(
        cdp,
        (value) =>
          value.length > 250 && (!fixture.authorLastName || value.includes(fixture.authorLastName)),
      );
      const contentOk = !fixture.authorLastName || text.includes(fixture.authorLastName);
      const ok =
        !/Application error|client-side exception/i.test(text) &&
        contentOk &&
        exceptions.length === 0 &&
        text.length > 250;
      if (!ok) failed++;
      console.log(`${ok ? 'PASS' : 'FAIL'} workbench-author ${authorPath} chars=${text.length}`);
      for (const error of exceptions.slice(0, 2)) {
        console.log(`  exception: ${error.replace(/\s+/g, ' ').slice(0, 900)}`);
      }
      try {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        saveScreenshot(shot.data, 'workbench-author');
      } catch {}
    } else {
      console.log('SKIP workbench-author (no creator in the seeded database)');
    }

    exceptions = [];
    consoleErrors = [];
    await viewport(390, 844, true);
    await cdp.send('Page.navigate', { url: `${base}/workbench/library` });
    await waitForUrl(cdp, `${base}/workbench/library`);
    const mobileText = await waitForText(cdp, (value) => value.length > 300);
    const horizontallyScrolling = await evaluate(
      cdp,
      'document.documentElement.scrollWidth > document.documentElement.clientWidth + 8',
    );
    const mobileOk =
      !/Application error|client-side exception/i.test(mobileText) &&
      exceptions.length === 0 &&
      horizontallyScrolling !== true;
    if (!mobileOk) failed++;
    console.log(
      `${mobileOk ? 'PASS' : 'FAIL'} workbench-mobile /workbench/library chars=${mobileText.length} overflow=${horizontallyScrolling}`,
    );
    try {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      saveScreenshot(shot.data, 'workbench-mobile');
    } catch {}

    cdp.close();
    console.log(`UI smoke: ${failed === 0 ? 'OK' : `${failed} failed`}`);
    if (failed) process.exitCode = 1;
  } catch (error) {
    if (chromeStderr.length) {
      console.error(chromeStderr.join('').slice(-4000));
    }
    throw error;
  } finally {
    cleanup();
  }
}

main().catch((error) => {
  console.error(`UI smoke failed: ${error.message}`);
  process.exitCode = 1;
});
