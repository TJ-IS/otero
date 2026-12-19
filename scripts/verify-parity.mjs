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
const openReadOnly = args.includes('--open-read-only');

const searchCases = [
  'articles?q=Parity%20Alpha',
  'articles?q=Parity&view=compact&resources=1',
  'articles?q=Alpha%20Parity&searchIn=titleAbstract&match=all&view=compact',
  'articles?q=Parity%20Alpha&searchIn=titleAbstract&match=phrase',
  'articles?q=Parity&searchIn=titleAbstract&pageSize=1&page=99',
  'articles?q=Body%20text&searchIn=fullText&match=phrase&view=compact',
  'articles/export?q=Parity&searchIn=titleAbstract&format=ris',
  'articles/export?q=Body%20text&searchIn=fullText&match=phrase&format=bibtex',
  'facets?q=Parity&searchIn=titleAbstract&hasFullText=1',
  'stats/timeline?q=Body%20text&searchIn=fullText&match=phrase',
  'search?q=Alpha&view=compact&resources=1',
  'authors?q=Alpha%2C%20Parity',
  'items/PARITY01/structure?parts=outline,figures',
  'items/PARITY02/structure?parts=outline',
  'articles?q=Parity&resources=1',
  'articles?q=Body%20text',
  'articles?q=https%3A%2F%2Fdoi.org%2F10.9999%2Fparity-alpha',
  'items/by-doi?doi=10.9999%2Fparity-alpha',
  'articles?q=Parity&pageSize=1&page=2',
  'articles?q=Parity&pageSize=1&page=99',
  'search?q=Parity&yearFrom=2021',
  'facets?q=Parity&hasFullText=1',
  'stats/timeline?q=Parity&hasFullText=0',
  'articles/export?q=Parity&format=bibtex',
  'articles/export?q=Parity&format=ris&hasFullText=1',
].map((endpoint) => ({ path: `/api/open/v1/${endpoint}&scope=all`, status: 200 }));

// Anvil account #0. Public test material; never use it for real funds.
const testKey =
  process.env.OTERO_TEST_WALLET_KEY ||
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

const cases = [
  { path: '/health' },
  { path: '/api/open/v1/scopes' },
  { path: '/api/open/v1/journals' },
  { path: '/api/open/v1/journals?scope=utd24' },
  { path: '/api/open/v1/journals/missing-pdf-dois?scope=ais&journal=MIS%20Quarterly' },
  { path: '/api/open/v1/articles?scope=ft50&resources=1&pageSize=5' },
  { path: '/api/open/v1/stats/overview?scope=all' },
  { path: '/api/open/v1/facets?scope=utd24&yearFrom=2020' },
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
  ...searchCases,
  { path: '/api/open/v1/items/UNKNOWNKEY' },
  { path: '/api/open/v1/items/UNKNOWNKEY/markdown' },
  { path: '/api/open/v1/SKILL.md' },
  { path: '/.well-known/agent-skills/otero-open-api/SKILL.md' },
  { path: '/api/open/v1/articles', method: 'POST' },
  { path: '/api/journals', auth: true },
  { path: '/api/items?pageSize=2', auth: true },
  { path: '/api/items?search=blockchain&pageSize=2', auth: true },
  { path: '/api/items/export?format=bibtex&pageSize=2', auth: true },
  { path: '/api/items/keys?pageSize=2', auth: true },
  { path: '/api/collections' },
  { path: '/api/stats/overview', auth: true },
  { path: '/api/stats/item-types', auth: true },
  { path: '/api/stats/years', auth: true },
  { path: '/api/stats/journals', auth: true },
  { path: '/api/stats/fulltext', auth: true },
  { path: '/api/stats/ingestion', auth: true },
  { path: '/api/stats/doi-coverage', auth: true },
  { path: '/api/stats/doi-coverage/breakdown', auth: true },
  { path: '/api/stats/doi-coverage/missing?pageSize=2', auth: true },
  { path: '/api/authors/analytics', auth: true },
  { path: '/api/authors/graph', auth: true },
  { path: '/api/authors/graph?minPapers=0', auth: true },
  { path: '/api/authors/graph?minPapers=2papers', auth: true },
  { path: '/api/authors/graph?minCollaborations=101', auth: true },
  { path: '/api/authors/graph?yearFrom=2100', auth: true },
  { path: '/api/authors/graph?journal=Not%20A%20Basket%20Journal', auth: true },
  {
    path: '/api/authors/graph?journal=MIS%20Quarterly&journal=Information%20Systems%20Research',
    auth: true,
  },
  { path: '/api/authors/graph?yearFrom=2025&yearTo=2020', auth: true },
  { path: '/api/merkle/root', auth: true },
  { path: '/api/fulltext/pending?pageSize=2', auth: true },
  { path: '/api/fulltext/parse-batch', method: 'POST', auth: true, body: '{}' },
  { path: '/api/fulltext/parse-batch', method: 'POST', auth: true, body: '{"keys":[]}' },
  {
    path: '/api/fulltext/parse-batch',
    method: 'POST',
    auth: true,
    body: '{"keys":["UNKNOWN"]}',
  },
  { path: '/api/fulltext/retry-failed', method: 'POST', auth: true, body: '' },
  { path: '/api/attachments/UNKNOWN/fulltext/' },
  { path: '/api/attachments/UNKNOWN/fulltext/missing.md' },
  { path: '/api/attachments/PARITY01/fulltext/full.md' },
  { path: '/api/attachments/PARITY01/fulltext/images/fig.png' },
  { path: '/api/admin/health', auth: true },
  { path: '/api/admin/duplicates', auth: true },
  { path: '/api/admin/trash?pageSize=2', auth: true },
  { path: '/api/admin/reconcile', auth: true },
  { path: '/api/admin/accounts?pageSize=2', auth: true },
  { path: '/api/admin/logs?path=%2F__parity_no_logs__', auth: true },
  { path: '/api/journals' },
  { path: '/api/items?pageSize=2' },
  { path: '/api/admin/health' },
  { path: '/api/items/UNKNOWN/crossref', method: 'POST', auth: true, body: '{}' },
  { path: '/api/items', method: 'POST', body: '{}' },
  { path: '/api/collections', method: 'POST', body: '{}' },
  { path: '/api/merkle/rebuild', method: 'POST' },
];

function normalize(text) {
  let out = text;
  out = out.replace(/\bhttp:\/\/127\.0\.0\.1:\d+/g, '<ORIGIN>');
  out = out.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?/g, '<TIMESTAMP>');
  out = out.replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/g, '<TIMESTAMP>');
  out = out.replace(/"(etag|buildId|generatedAt|requestId)"\s*:\s*"[^"]*"/g, '"$1":"<VOLATILE>"');
  return out.replace(/\n+$/, '');
}

async function request(base, path, { method = 'GET', token, body, contentType } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body != null) headers['content-type'] = contentType || 'application/json';
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body,
    redirect: 'manual',
  });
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
  if (openReadOnly) {
    return compareCases([
      { path: '/api/open/v1/scopes', status: 200 },
      { path: '/api/open/v1/scopes?view=compact', status: 200 },
      { path: '/api/open/v1/journals?scope=all', status: 200 },
      { path: '/api/open/v1/SKILL.md', status: 200 },
      { path: '/.well-known/agent-skills/otero-open-api/SKILL.md', status: 200 },
      { path: '/api/open/v1/articles?scope=all&journal=MISQ', status: 400 },
      { path: '/api/open/v1/articles?scope=unknown', status: 400 },
      { path: '/api/open/v1/articles?scope=all&q=x&q=y&searchIn=titleAbstract', status: 400 },
      { path: '/api/open/v1/items/by-doi?scope=all', status: 400 },
      { path: '/api/open/v1/articles/export?scope=all&format=bad', status: 400 },
      { path: '/api/open/v1/articles?scope=all&view=compact&resources=1', status: 200 },
      { path: '/api/open/v1/articles?scope=all&year=2020-2022', status: 400 },
      { path: '/api/open/v1/articles?scope=all&hasFullText=yes', status: 400 },
      { path: '/api/open/v1/articles?scope=all&searchIn=fullText', status: 400 },
      { path: '/api/open/v1/items/PARITY01/structure?scope=all&parts=bad', status: 400 },
      ...searchCases,
    ]);
  }
  const session = await login(reference);
  const me = await requestJSON(target, '/api/auth/me', {
    headers: { authorization: `Bearer ${session.token}` },
  });
  if (me.status !== 200 || me.body?.address !== session.address) {
    throw new Error(`target did not accept the reference token (status ${me.status})`);
  }

  const fixture = await requestJSON(reference, '/api/items/PARITY04', {
    headers: { authorization: `Bearer ${session.token}` },
  });
  let item = fixture.status === 200 ? fixture.body : null;
  if (!item?.key) {
    const items = await requestJSON(reference, '/api/items?pageSize=1', {
      headers: { authorization: `Bearer ${session.token}` },
    });
    item = items.body?.items?.[0];
  }
  if (!item?.key) throw new Error('parity database has no items');

  const collections = await requestJSON(reference, '/api/collections', {
    headers: { authorization: `Bearer ${session.token}` },
  });
  const collection =
    collections.body?.collections?.find((entry) => entry.key === 'PARITYCO') ||
    collections.body?.collections?.[0];

  const authorID = item.creators?.[0]?.id;
  const doi = item.fields?.DOI;
  const allItems = await requestJSON(reference, '/api/items?pageSize=200', {
    headers: { authorization: `Bearer ${session.token}` },
  });
  const noDoiItem = (allItems.body?.items || []).find((entry) => !entry.fields?.DOI);
  const replacements = {
    itemKey: item.key,
    authorID: authorID ? String(authorID) : null,
    collectionKey: collection?.key || null,
    doi: doi || null,
    noDoiKey: noDoiItem?.key || null,
  };
  const dynamicCases = [
    { path: '/api/items/{itemKey}', auth: true },
    { path: '/api/items/{itemKey}/export?format=bibtex', auth: true },
    { path: '/api/items/{itemKey}/attachments', auth: true },
    { path: '/api/items/{itemKey}/fulltext', auth: true },
    { path: '/api/items/{itemKey}/fulltext/structure', auth: true },
    { path: '/api/items/{itemKey}/fulltext/parse', method: 'POST', auth: true, body: '' },
    { path: '/api/items/{itemKey}/fulltext', method: 'DELETE', auth: true },
    { path: '/api/items/{itemKey}/extract', method: 'POST', auth: true, body: '{}' },
    { path: '/api/items/{itemKey}/calibrate', method: 'POST', auth: true, body: '{}' },
    {
      path: '/api/fulltext/parse-batch',
      method: 'POST',
      auth: true,
      body: JSON.stringify({ keys: ['{itemKey}'] }),
    },
    { path: '/api/attachments/{itemKey}/fulltext/' },
    { path: '/api/attachments/{itemKey}/fulltext/missing.md' },
  ];
  if (replacements.collectionKey) {
    dynamicCases.push(
      { path: '/api/collections/{collectionKey}' },
      { path: '/api/items?collection={collectionKey}&pageSize=2', auth: true },
      { path: '/api/items/keys?collection={collectionKey}' },
    );
  }
  if (replacements.authorID) {
    dynamicCases.push(
      { path: '/api/authors/{authorID}', auth: true },
      { path: '/api/authors/{authorID}?includeDeleted=1', auth: true },
    );
  }
  if (replacements.noDoiKey) {
    dynamicCases.push({
      path: '/api/items/{noDoiKey}/crossref',
      method: 'POST',
      auth: true,
      body: '{}',
    });
  }
  if (replacements.doi) {
    dynamicCases.push({ path: '/api/merkle/exists?doi={doi}' });
    const proof = await requestJSON(
      reference,
      `/api/merkle/exists?doi=${encodeURIComponent(replacements.doi)}`,
    );
    if (proof.body?.proof) {
      dynamicCases.push({
        path: '/api/merkle/verify',
        method: 'POST',
        body: JSON.stringify({ doi: replacements.doi, proof: proof.body.proof }),
      });
    }
  }
  for (const testCase of dynamicCases) {
    let path = testCase.path;
    let body = testCase.body;
    for (const [name, value] of Object.entries(replacements)) {
      if (!value) continue;
      path = path.replaceAll(`{${name}}`, encodeURIComponent(value));
      if (body) body = body.replaceAll(`{${name}}`, value);
    }
    cases.push({ ...testCase, path, body });
  }

  return compareCases(cases, session);
}

async function compareCases(selectedCases, session) {
  const failures = [];
  for (const testCase of selectedCases) {
    const options = {
      method: testCase.method,
      token: testCase.auth ? session.token : undefined,
      body: testCase.body,
      contentType: testCase.contentType,
    };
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
    if (testCase.status && expected.status !== testCase.status) {
      problems.push(`reference status ${expected.status} != ${testCase.status}`);
    }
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
  console.log(
    `Node/Go parity: ${selectedCases.length - failures.length}/${selectedCases.length} passed`,
  );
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
