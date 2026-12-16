import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

const digest = (name) => createHash('sha256').update(name).digest('hex');
const missing = () => Object.assign(new Error('Object not found'), { code: 'NoSuchKey' });

function objectPath(root, name) {
  if (
    !name ||
    name.split('/').some((part) => !part || part === '.' || part === '..') ||
    name.includes('\\')
  ) {
    throw new Error('Invalid object name');
  }
  return path.join(root, 'objects', name);
}

async function localStat(name) {
  try {
    const info = await stat(name);
    return info.isFile() ? info : null;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

async function readDirectory(dir, options) {
  try {
    return await readdir(dir, options);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function* localEntries(root, dir = '') {
  for (const entry of await readDirectory(path.join(root, 'objects', dir), {
    withFileTypes: true,
  })) {
    const name = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) yield* localEntries(root, name);
    if (entry.isFile() && !entry.name.startsWith('.otero-upload-')) {
      const info = await localStat(objectPath(root, name));
      if (info) yield { name, size: info.size, lastModified: info.mtime };
    }
  }
}

/** Read through to the source bucket. Keep every mutation in the local overlay. */
export function withS3Overlay(client, root) {
  const marks = path.join(root, 'deleted');
  const deletedPath = (name) => path.join(marks, digest(name));

  async function* list(bucket, prefix, recursive) {
    const known = new Set();
    const deleted = new Set(await readDirectory(marks));
    for await (const object of localEntries(root)) {
      if (!object.name.startsWith(prefix)) continue;
      let entry = object;
      if (!recursive) {
        const delimiter = object.name.indexOf('/', prefix.length);
        if (delimiter !== -1) entry = { prefix: object.name.slice(0, delimiter + 1) };
      }
      const key = entry.name || entry.prefix;
      if (known.has(key)) continue;
      known.add(key);
      yield entry;
    }
    for await (const entry of client.listObjectsV2(bucket, prefix, recursive)) {
      const key = entry.name || entry.prefix;
      if (!key || known.has(key) || (entry.name && deleted.has(digest(entry.name)))) continue;
      yield entry;
    }
  }

  async function remove(name) {
    const file = objectPath(root, name);
    await mkdir(marks, { recursive: true });
    await writeFile(deletedPath(name), '');
    await rm(file, { force: true });
  }

  return {
    bucketExists: (bucket) => client.bucketExists(bucket),
    async getObject(bucket, name) {
      const file = objectPath(root, name);
      if (await localStat(file)) return createReadStream(file);
      if (existsSync(deletedPath(name))) throw missing();
      return client.getObject(bucket, name);
    },
    async getPartialObject(bucket, name, offset, length) {
      const file = objectPath(root, name);
      if (await localStat(file)) {
        return createReadStream(file, { start: offset, end: offset + length - 1 });
      }
      if (existsSync(deletedPath(name))) throw missing();
      return client.getPartialObject(bucket, name, offset, length);
    },
    async statObject(bucket, name) {
      const info = await localStat(objectPath(root, name));
      if (info) return { size: info.size, lastModified: info.mtime };
      if (existsSync(deletedPath(name))) throw missing();
      return client.statObject(bucket, name);
    },
    async fPutObject(_bucket, name, source) {
      const dest = objectPath(root, name);
      const dir = path.dirname(dest);
      await mkdir(dir, { recursive: true });
      const temp = path.join(dir, `.otero-upload-${randomUUID()}`);
      try {
        await copyFile(source, temp);
        await rename(temp, dest);
      } finally {
        await rm(temp, { force: true });
      }
      return {};
    },
    removeObject: (_bucket, name) => remove(name),
    async removeObjects(_bucket, objects) {
      for (const object of objects) await remove(typeof object === 'string' ? object : object.name);
    },
    listObjectsV2: (bucket, prefix = '', recursive = false) =>
      Readable.from(list(bucket, prefix, recursive)),
  };
}
