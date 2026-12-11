import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { test } from 'node:test';
import { withS3Overlay } from '../src/services/s3Overlay.js';

test('development object writes and deletions stay local while untouched files read through', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'otero-overlay-'));
  try {
    const original = { 'AB/source.pdf': 'source', 'AB/existing.pdf': 'existing' };
    const remote = {
      getObject: async (_bucket, key) => Readable.from([original[key]]),
      listObjectsV2: () => Readable.from(Object.keys(original).map((name) => ({ name }))),
      fPutObject: () => assert.fail('Attempted an upload to the source bucket'),
      removeObject: () => assert.fail('Attempted to delete from the source bucket'),
      removeObjects: () => assert.fail('Attempted a batch deletion from the source bucket'),
    };
    const client = withS3Overlay(remote, root);
    const upload = path.join(root, 'upload');
    await writeFile(upload, 'replacement');
    assert.equal(await text(await client.getObject('source', 'AB/source.pdf')), 'source');
    await client.fPutObject('source', 'AB/source.pdf', upload);
    await client.removeObjects('source', [{ name: 'AB/existing.pdf' }]);
    assert.equal(await text(await client.getObject('source', 'AB/source.pdf')), 'replacement');
    const restarted = withS3Overlay(remote, root);
    await assert.rejects(restarted.getObject('source', 'AB/existing.pdf'), { code: 'NoSuchKey' });
    const listed = await restarted.listObjectsV2('source', 'AB/', true).toArray();
    assert.deepEqual(
      listed.map(({ name }) => name),
      ['AB/source.pdf'],
    );
    await assert.rejects(
      client.fPutObject('source', '../escape.pdf', upload),
      /Invalid object name/,
    );
    assert.equal(original['AB/source.pdf'], 'source');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
