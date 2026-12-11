#!/usr/bin/env node
/**
 * Compare the legacy Node implementation with the Go server against the same
 * seeded database. This is the local integration gate used while the byte
 * exact contract snapshots are intentionally disabled.
 *
 * Usage:
 *   node scripts/verify-parity.mjs \
 *     --reference http://127.0.0.1:8091 \
 *     --target http://127.0.0.1:8090
 */
import { privateKeyToAccount } from 'viem/accounts';

const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const reference = arg('reference', 'http://127.0.0.1:8091').replace(/\/$/, '');
const target = arg('target', 'http://127.0.0.1:8090').replace(/\/$/, '');
const verbose = args.includes('--verbose');

// Anvil account #0. Public test material; never use it for real funds.
const testKey =
  process.env.OTERO_TEST_WALLET_KEY ||
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

const cases = [
  { path: '/health' },
  { path: '/api/open/v1/journals' },
  { path: '/api/open/v1/articles?pageSize=2' },
  {
    path: '/api/open/v1/articles?journal=MIS%20Quarterly&yearFrom=2010&yearTo=2020&pageSize=5',
  },
  { path: '/api/open/v1/articles/export?format=bibtex&pageSize=2' },
  { path: '/api/open/v1/articles/export?format=ris&pageSize=2' },
  { path: '/api/open/v1/facets' },
  { path: '/api/open/v1/stats/overview' },
  { path: '/api/open/v1/stats/timeline' },
  { path: '/api/open/v1/authors?pageSize=2' },
  { path: '/api/open/v1/search?q=blockchain' },
  { path: '/api/open/v1/items/UNKNOWNKEY' },
  { path: '/api/open/v1/items/UNKNOWNKEY/markdown' },
  { path: '/api/open/v1/SKILL.md' },
  { path: '/.well-known/agent-skills/otero-open-api/SKILL.md' },
  { path: '/api/open/v1/articles', method: 'POST' },
  { path: '/api/journals', auth: true },
  { path: '/api/items?pageSize=2', auth: true },
  { path: '/api/items?search=blockchain&pageSize=2', auth: true },
  { path: '/api/stats/overview', auth: true },
  { path: '/api/stats/item-types', auth: true },
  { path: '/api/journals' },
  { path: '/api/items?pageSize=2' },
];

function normalize(text) {
  let out = text;
  out = out.replace(/\bhttp:\/\/127\.0\.0\.1:\d+/g, '<ORIGIN>');
  out = out.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?/g, '<TIMESTAMP>');
  out = out.replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g, '<TIMESTAMP>');
  out = out.replace(/"(etag|buildId|generatedAt|requestId)"\s*:\s*"[^"]*"/g, '"$1":"<VOLATILE>"');
  return out.replace(/\n+$/, '');
}

async function request(base, path, { method = 'GET', token } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${base}${path}`, { method, headers, redirect: 'manual' });
  return {
    status: response.status,
    contentType: (response.headers.get('content-type') || '').split(';')[0].trim(),
    body: normalize(await response.text()),
  };
}

async function requestJSON(base, path, init) {
  const response = await fetch(`${base}${path}`, init);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

async function login(base) {
  const account = privateKeyToAccount(testKey);
  const nonce = await requestJSON(
    base,
    `/api/auth/nonce?address=${encodeURIComponent(account.address)}`,
  );
  if (nonce.status !== 200 || !nonce.body?.message || !nonce.body?.nonce) {
    throw new Error(`reference nonce failed with status ${nonce.status}`);
  }
  const signature = await account.signMessage({ message: nonce.body.message });
  const verified = await requestJSON(base, '/api/auth/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      address: account.address,
      nonce: nonce.body.nonce,
      signature,
    }),
  });
  if (verified.status !== 200 || !verified.body?.token) {
    throw new Error(`reference login failed with status ${verified.status}`);
  }
  if (!verified.body.canEdit) {
    throw new Error(
      `${account.address} is not an editor; set OTERO_EDITOR_WHITELIST for the parity database`,
    );
  }
  return { address: account.address, token: verified.body.token };
}

function firstDifference(expected, actual) {
  const left = expected.split('\n');
  const right = actual.split('\n');
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    if (left[index] !== right[index]) {
      return {
        line: index + 1,
        expected: left[index] ?? '<EOF>',
        actual: right[index] ?? '<EOF>',
      };
    }
  }
  return null;
}

async function main() {
  const session = await login(reference);
  const me = await requestJSON(target, '/api/auth/me', {
    headers: { authorization: `Bearer ${session.token}` },
  });
  if (me.status !== 200 || me.body?.address !== session.address) {
    throw new Error(`target did not accept the reference token (status ${me.status})`);
  }

  const failures = [];
  for (const testCase of cases) {
    const options = { method: testCase.method, token: testCase.auth ? session.token : undefined };
    let expected;
    let actual;
    try {
      [expected, actual] = await Promise.all([
        request(reference, testCase.path, options),
        request(target, testCase.path, options),
      ]);
    } catch (error) {
      failures.push({ path: testCase.path, reason: error.message });
      continue;
    }

    const problems = [];
    if (expected.status !== actual.status) {
      problems.push(`status ${actual.status} != ${expected.status}`);
    }
    if (expected.contentType !== actual.contentType) {
      problems.push(`content-type "${actual.contentType}" != "${expected.contentType}"`);
    }
    if (expected.body !== actual.body) {
      const difference = firstDifference(expected.body, actual.body);
      problems.push(
        difference
          ? `body differs at line ${difference.line}\n      expected: ${difference.expected.slice(
              0,
              240,
            )}\n      actual:   ${difference.actual.slice(0, 240)}`
          : 'body differs only in trailing newlines',
      );
    }
    if (problems.length) {
      failures.push({ path: testCase.path, reason: problems.join('; ') });
    } else if (verbose) {
      console.log(`  ✓ ${testCase.path}`);
    }
  }

  console.log('');
  console.log(`Node/Go parity: ${cases.length - failures.length}/${cases.length} passed`);
  console.log(`Reference: ${reference}`);
  console.log(`Target:    ${target}`);
  if (failures.length) {
    for (const failure of failures) {
      console.error(`  ✗ ${failure.path}`);
      console.error(`    ${failure.reason}`);
    }
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`Parity failed: ${error.message}`);
  process.exitCode = 1;
});
