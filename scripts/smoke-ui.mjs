#!/usr/bin/env node
/**
 * Browser smoke test for the locale-first Next.js application shell.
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

async function waitForSelector(cdp, selector, timeout = timeoutMs) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = await evaluate(
      cdp,
      `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
    );
    if (found) return true;
    await sleep(150);
  }
  return false;
}

async function waitForDialog(cdp, needle, timeout = 5_000) {
  const expected = JSON.stringify(needle);
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = await evaluate(
      cdp,
      `[...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some(
        (dialog) => (dialog.textContent || '').includes(${expected}),
      )`,
    );
    if (found) return true;
    await sleep(150);
  }
  return false;
}

async function clickSelector(cdp, selector) {
  return evaluate(
    cdp,
    `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return false;
      element.click();
      return true;
    })()`,
  );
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
  const value = await evaluate(
    cdp,
    `document.querySelector(${JSON.stringify(selector)})?.value ?? null`,
  );
  if (value === text) return value;

  await evaluate(
    cdp,
    `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return false;
      const prototype =
        element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, ${JSON.stringify(text)});
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
  );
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

    await cdp.send('Page.navigate', { url: `${base}/en` });
    await waitForUrl(cdp, `${base}/en`);
    await waitForText(cdp, (text) => /Otero/.test(text) && text.length > 200, 15_000);
    if (session) {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `try {
          localStorage.setItem('otero:auth:v1', ${JSON.stringify(session.token)});
        } catch {}`,
      });
      await evaluate(
        cdp,
        `localStorage.setItem('otero:auth:v1', ${JSON.stringify(session.token)}); true`,
      );
      await cdp.send('Page.reload');
      await waitForUrl(cdp, `${base}/en`);
      const restored = await waitForText(
        cdp,
        (text) => /Otero/.test(text) && /Editable/.test(text),
        15_000,
      );
      if (!/Editable/.test(restored)) {
        throw new Error('wallet session did not restore in the browser');
      }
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
        path: '/en',
        expect: (text) => /Otero/.test(text) && text.length > 200,
      },
      {
        name: 'zh-home',
        path: '/zh-CN',
        expect: (text) => /Otero/.test(text) && text.length > 200,
      },
      {
        name: 'app-library',
        path: '/en/library',
        expect: (text) =>
          /All items/.test(text) && (/No items yet/.test(text) || text.length > 1200),
        screenshot: true,
      },
      {
        name: 'app-journals',
        path: '/en/journals',
        expect: (text) => /MIS Quarterly/.test(text) && text.length > 500,
      },
      {
        name: 'app-search',
        path: '/en/search?q=blockchain',
        expect: (text) => /No items found|blockchain/i.test(text) && /Search|result/i.test(text),
      },
      {
        name: 'app-dashboard',
        path: '/en/dashboard',
        expect: (text) =>
          /Overview/.test(text) && /AIS Basket coverage/.test(text) && text.length > 300,
        screenshot: true,
      },
      {
        name: 'app-admin',
        path: '/en/admin',
        expect: (text) => /Database & storage/.test(text) && text.length > 200,
        screenshot: true,
      },
      {
        name: 'app-docs',
        path: '/en/docs/api',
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
    await cdp.send('Page.navigate', { url: `${base}/en/library` });
    await waitForUrl(cdp, `${base}/en/library`);
    await waitForSelector(cdp, 'input[placeholder*="Search title"]', 10_000);
    const typed = await typeInto(cdp, 'input[placeholder*="Search title"]', 'blockchain');
    const interactiveOk = typed === 'blockchain' && exceptions.length === 0;
    if (!interactiveOk) failed++;
    console.log(
      `${interactiveOk ? 'PASS' : 'FAIL'} app-library-search-input value=${JSON.stringify(typed)}`,
    );
    for (const error of exceptions.slice(0, 2)) {
      console.log(`  exception: ${error.replace(/\s+/g, ' ').slice(0, 900)}`);
    }

    exceptions = [];
    consoleErrors = [];
    await viewport(1440, 1000);
    await cdp.send('Page.navigate', { url: `${base}/en/library` });
    await waitForUrl(cdp, `${base}/en/library`);
    await waitForText(cdp, (value) => /All items/.test(value) && value.length > 300);
    const hasRow = await waitForSelector(cdp, '[data-key]', 5_000);
    const selectedRowKey = hasRow
      ? await evaluate(
          cdp,
          `(() => {
            const row = document.querySelector('[data-key]');
            if (!row) return null;
            row.click();
            return row.getAttribute('data-key');
          })()`,
        )
      : null;
    const detailOpened = selectedRowKey ? await waitForSelector(cdp, '[role="dialog"]') : false;
    const detailReady = detailOpened
      ? await waitForSelector(cdp, '[role="dialog"] [role="tab"]', 10_000)
      : false;
    const detailTabs = await evaluate(
      cdp,
      `(() => {
        const tabs = [...document.querySelectorAll('[role="dialog"] [role="tab"]')];
        return {
          count: tabs.length,
          selected: tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true').length,
        };
      })()`,
    );
    if (selectedRowKey) {
      await sleep(300);
      try {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        saveScreenshot(shot.data, 'app-item-detail');
      } catch {}
    }
    const exportClicked = await clickSelector(cdp, 'button[title="Export BibTeX"]');
    const exportOpened = exportClicked ? await waitForDialog(cdp, 'Export BibTeX') : false;
    if (exportOpened) {
      await sleep(300);
      try {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        saveScreenshot(shot.data, 'app-item-export');
      } catch {}
    }
    const exportCloseClicked = exportOpened
      ? await evaluate(
          cdp,
          `(() => {
            const dialog = [...document.querySelectorAll('[role="dialog"]')].find((entry) =>
              (entry.textContent || '').includes('Export BibTeX'),
            );
            if (!dialog) return false;
            const buttons = [...dialog.querySelectorAll('button')];
            const close =
              buttons.find((button) => button.textContent.trim() === 'Close') ||
              buttons.find((button) => button.getAttribute('aria-label') === 'Close');
            if (!close) return false;
            close.click();
            return true;
          })()`,
        )
      : false;
    if (exportCloseClicked) await sleep(400);
    const exportGone = !(await evaluate(
      cdp,
      `[...document.querySelectorAll('[role="dialog"]')].some((dialog) =>
        (dialog.textContent || '').includes('Export BibTeX'),
      )`,
    ));
    const detailCloseClicked = await evaluate(
      cdp,
      `(() => {
        const dialogs = [...document.querySelectorAll('[role="dialog"]')];
        const dialog = dialogs[dialogs.length - 1];
        if (!dialog) return false;
        const buttons = [...dialog.querySelectorAll('button')];
        const close =
          buttons.find((button) => button.textContent.trim() === 'Close') ||
          buttons.find((button) => button.getAttribute('aria-label') === 'Close');
        if (!close) return false;
        close.click();
        return true;
      })()`,
    );
    if (detailCloseClicked) await sleep(400);
    const detailGone = !(await evaluate(cdp, `Boolean(document.querySelector('[role="dialog"]'))`));
    const fatalDetailExceptions = exceptions.filter(
      (error) => !/ResizeObserver loop|Failed to fetch|401|403/i.test(error),
    );
    const detailOk =
      !selectedRowKey ||
      (detailOpened &&
        detailReady &&
        detailTabs.count >= 1 &&
        detailTabs.selected === 1 &&
        exportOpened &&
        exportCloseClicked &&
        exportGone &&
        detailCloseClicked &&
        detailGone &&
        fatalDetailExceptions.length === 0);
    if (!detailOk) failed++;
    console.log(
      `${
        selectedRowKey ? (detailOk ? 'PASS' : 'FAIL') : 'SKIP'
      } app-item-detail-dialog row=${selectedRowKey} tabs=${detailTabs.count}/${detailTabs.selected} export=${exportOpened}`,
    );
    for (const error of fatalDetailExceptions.slice(0, 3)) {
      console.log(`  exception: ${error.replace(/\s+/g, ' ').slice(0, 900)}`);
    }

    exceptions = [];
    consoleErrors = [];
    await cdp.send('Page.navigate', { url: `${base}/en/admin/duplicates` });
    await waitForUrl(cdp, `${base}/en/admin/duplicates`);
    await waitForText(
      cdp,
      (value) => /Full scan/.test(value) && /Query by fields/.test(value),
      15_000,
    );
    const tabSwitch = await evaluate(
      cdp,
      `(() => {
        const list = [...document.querySelectorAll('[role="tablist"]')].find(
          (entry) =>
            (entry.textContent || '').includes('Full scan') &&
            (entry.textContent || '').includes('Query by fields'),
        );
        const tabs = list ? [...list.querySelectorAll('[role="tab"]')] : [];
        if (tabs.length < 2) return { count: tabs.length, before: [] };
        const before = tabs.map((tab) => tab.getAttribute('aria-selected'));
        tabs[1].click();
        return { count: tabs.length, before, labels: tabs.map((tab) => tab.textContent.trim()) };
      })()`,
    );
    await sleep(400);
    const tabAfter = await evaluate(
      cdp,
      `(() => {
        const list = [...document.querySelectorAll('[role="tablist"]')].find(
          (entry) =>
            (entry.textContent || '').includes('Full scan') &&
            (entry.textContent || '').includes('Query by fields'),
        );
        const tabs = list ? [...list.querySelectorAll('[role="tab"]')] : [];
        return {
          selected: tabs.map((tab) => tab.getAttribute('aria-selected')),
          inputs: [...document.querySelectorAll('input[placeholder]')].map(
            (input) => input.placeholder,
          ),
        };
      })()`,
    );
    try {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      saveScreenshot(shot.data, 'app-admin-duplicates-tabs');
    } catch {}
    await evaluate(
      cdp,
      `(() => {
        const list = [...document.querySelectorAll('[role="tablist"]')].find(
          (entry) =>
            (entry.textContent || '').includes('Full scan') &&
            (entry.textContent || '').includes('Query by fields'),
        );
        list?.querySelectorAll('[role="tab"]')[1]?.focus();
        return Boolean(list);
      })()`,
    );
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'ArrowLeft',
      code: 'ArrowLeft',
      windowsVirtualKeyCode: 37,
      nativeVirtualKeyCode: 37,
    });
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'ArrowLeft',
      code: 'ArrowLeft',
      windowsVirtualKeyCode: 37,
      nativeVirtualKeyCode: 37,
    });
    await sleep(300);
    const tabAfterKey = await evaluate(
      cdp,
      `(() => {
        const list = [...document.querySelectorAll('[role="tablist"]')].find(
          (entry) =>
            (entry.textContent || '').includes('Full scan') &&
            (entry.textContent || '').includes('Query by fields'),
        );
        const tabs = list ? [...list.querySelectorAll('[role="tab"]')] : [];
        return { selected: tabs.map((tab) => tab.getAttribute('aria-selected')) };
      })()`,
    );
    const tabsOk =
      tabSwitch.count >= 2 &&
      tabSwitch.before[0] === 'true' &&
      tabAfter.selected[0] === 'false' &&
      tabAfter.selected[1] === 'true' &&
      tabAfter.inputs.includes('Title') &&
      tabAfter.inputs.includes('Author last name') &&
      tabAfterKey.selected[0] === 'true' &&
      tabAfterKey.selected[1] === 'false';
    if (!tabsOk) failed++;
    console.log(
      `${tabsOk ? 'PASS' : 'FAIL'} app-admin-duplicates-tabs labels=${(tabSwitch.labels || []).join('|')} click=${tabAfter.selected.join(',')} arrows=${tabAfterKey.selected.join(',')}`,
    );

    const fixture = await getFixtureItem();
    if (fixture?.key) {
      exceptions = [];
      consoleErrors = [];
      await viewport(1440, 1000);
      await evaluate(
        cdp,
        `localStorage.setItem(
          ${JSON.stringify(`otero.chat.${fixture.key}`)},
          JSON.stringify([
            { id: 'smoke-1', role: 'user', parts: [{ type: 'text', text: 'smoke test' }] },
          ]),
        ); true`,
      );
      await cdp.send('Page.navigate', { url: `${base}/en/items/${fixture.key}` });
      await waitForUrl(cdp, `${base}/en/items/${fixture.key}`);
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
      console.log(`${ok ? 'PASS' : 'FAIL'} app-item /en/items/${fixture.key} chars=${text.length}`);
      for (const error of exceptions.slice(0, 2)) {
        console.log(`  exception: ${error.replace(/\s+/g, ' ').slice(0, 900)}`);
      }

      exceptions = [];
      consoleErrors = [];
      const chatClicked = await clickSelector(cdp, 'button[title="Chat with paper assistant"]');
      const chatOpen = chatClicked && (await waitForSelector(cdp, '#item-assistant-panel'));
      const clearClicked =
        chatOpen && (await clickSelector(cdp, 'button[title="Clear conversation"]'));
      const alertOpened = clearClicked && (await waitForDialog(cdp, 'Clear conversation?'));
      if (alertOpened) {
        await sleep(300);
        try {
          const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
          saveScreenshot(shot.data, 'app-item-chat-confirm');
        } catch {}
      }
      if (alertOpened) {
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Escape',
          code: 'Escape',
          windowsVirtualKeyCode: 27,
          nativeVirtualKeyCode: 27,
        });
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'Escape',
          code: 'Escape',
          windowsVirtualKeyCode: 27,
          nativeVirtualKeyCode: 27,
        });
        await sleep(350);
      }
      const alertPersisted =
        alertOpened &&
        (await evaluate(
          cdp,
          `[...document.querySelectorAll('[role="alertdialog"]')].some((dialog) =>
            (dialog.textContent || '').includes('Clear conversation?'),
          )`,
        ));
      const cancelClicked = alertPersisted
        ? await evaluate(
            cdp,
            `(() => {
              const dialog = [...document.querySelectorAll('[role="alertdialog"]')].find((entry) =>
                (entry.textContent || '').includes('Clear conversation?'),
              );
              if (!dialog) return false;
              const cancel = [...dialog.querySelectorAll('button')].find(
                (button) => button.textContent.trim() === 'Cancel',
              );
              if (!cancel) return false;
              cancel.click();
              return true;
            })()`,
          )
        : false;
      if (cancelClicked) await sleep(400);
      const alertGone = !(await evaluate(
        cdp,
        `[...document.querySelectorAll('[role="alertdialog"]')].some((dialog) =>
          (dialog.textContent || '').includes('Clear conversation?'),
        )`,
      ));
      const chatOk = chatOpen && alertOpened && alertPersisted && cancelClicked && alertGone;
      if (!chatOk) failed++;
      console.log(
        `${chatOk ? 'PASS' : 'FAIL'} app-item-chat-confirm panel=${chatOpen} alert=${alertOpened} escape=${alertPersisted}`,
      );
      for (const error of exceptions.slice(0, 2)) {
        console.log(`  exception: ${error.replace(/\s+/g, ' ').slice(0, 900)}`);
      }

      if (chatOk) {
        await clickSelector(cdp, '#item-assistant-panel button[title="Close"]');
        await sleep(350);
      }
      try {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        saveScreenshot(shot.data, 'app-item');
      } catch {}
    } else {
      console.log('SKIP app-item (no item in the seeded database)');
    }

    if (fixture?.authorID) {
      exceptions = [];
      consoleErrors = [];
      await viewport(1440, 1000);
      const authorPath = `/en/authors/${fixture.authorID}`;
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
      console.log(`${ok ? 'PASS' : 'FAIL'} app-author ${authorPath} chars=${text.length}`);
      for (const error of exceptions.slice(0, 2)) {
        console.log(`  exception: ${error.replace(/\s+/g, ' ').slice(0, 900)}`);
      }
      try {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        saveScreenshot(shot.data, 'app-author');
      } catch {}
    } else {
      console.log('SKIP app-author (no creator in the seeded database)');
    }

    exceptions = [];
    consoleErrors = [];
    await viewport(390, 844, true);
    await cdp.send('Page.navigate', { url: `${base}/en/library` });
    await waitForUrl(cdp, `${base}/en/library`);
    const mobileText = await waitForText(
      cdp,
      (value) => /All items/.test(value) && value.length > 100,
    );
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
      `${mobileOk ? 'PASS' : 'FAIL'} app-mobile-library /en/library chars=${mobileText.length} overflow=${horizontallyScrolling}`,
    );
    try {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      saveScreenshot(shot.data, 'app-mobile-library');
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
