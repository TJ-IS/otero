import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { api, clearBrowseCache, setAuthToken, setRequestScope } from '../web-mui/api/client.js';

beforeEach(() => {
  globalThis.location = new URL('http://localhost/');
  setRequestScope('ais', 'ais:1');
});

afterEach(() => {
  delete globalThis.location;
  setAuthToken(null);
  clearBrowseCache();
});

test('a late response from the previous account cannot repopulate the browse cache', async (t) => {
  const previous = Promise.withResolvers();
  const requests = t.mock.method(globalThis, 'fetch', async () =>
    globalThis.Response.json({ key: 'A', title: 'current' }),
  );
  requests.mock.mockImplementationOnce(() => previous.promise);
  setAuthToken('previous');
  const pending = api.getItem('A', { reuse: true });
  setAuthToken(null);
  await api.getItem('A', { reuse: true });
  previous.resolve(globalThis.Response.json({ key: 'A', title: 'previous' }));
  await pending;
  assert.equal((await api.getItem('A', { reuse: true })).title, 'current');
  assert.equal(requests.mock.callCount(), 2);
});

test('selecting a prefetched row reuses the request and respects scope and edition', async (t) => {
  const requests = t.mock.method(globalThis, 'fetch', async (path) =>
    globalThis.Response.json({ key: 'A', path }),
  );
  api.prefetchItem('A');
  const selected = await api.getItem('A', { reuse: true });
  assert.equal(requests.mock.callCount(), 1);
  assert.match(selected.path, /scope=ais/);
  const other = await api.getItem('A', { reuse: true, scope: 'utd24' });
  assert.match(other.path, /scope=utd24/);
  setRequestScope('ais', 'ais:2');
  await api.getItem('A', { reuse: true });
  assert.equal(requests.mock.callCount(), 3);
});

test('polling sees extraction finish and only reuses the completed text for 30 seconds', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const requests = t.mock.method(globalThis, 'fetch', async () =>
    globalThis.Response.json({ state: 'done', markdown: 'paper' }),
  );
  requests.mock.mockImplementationOnce(async () => globalThis.Response.json({ state: 'running' }));
  const read = () => api.getFulltext('A', { reuse: true });
  assert.equal((await read()).state, 'running');
  assert.equal((await read()).markdown, 'paper');
  await read();
  assert.equal(requests.mock.callCount(), 2);
  now += 30_000;
  await read();
  assert.equal(requests.mock.callCount(), 3);
});
