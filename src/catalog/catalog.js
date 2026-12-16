import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { withTransaction } from '../db/connection.js';

const directory = fileURLToPath(new URL('.', import.meta.url));
const loadJSON = (name) => JSON.parse(readFileSync(name, 'utf8'));
const normalize = (value) =>
  value
    .toLowerCase()
    .replaceAll('&', ' and ')
    .replace(/[\p{P}\s]+/gu, ' ')
    .trim();

export function loadCatalog(root = directory) {
  const data = loadJSON(path.join(root, 'journals.json'));
  const lists = path.join(root, 'lists');
  const versions = readdirSync(lists, { recursive: true })
    .filter((file) => file.endsWith('.json'))
    .map((file) => loadJSON(path.join(lists, file)))
    .sort((a, b) => a.from.localeCompare(b.from));
  return validateCatalog({ ...data, versions });
}

function validDate(value) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

export function validateCatalog(catalog) {
  const { journals, lineage, versions } = catalog;
  const titles = new Set();
  const names = new Map();
  const numbers = new Set();
  for (const journal of journals) {
    const { title, aliases, issns, homepage } = journal;
    if (
      !['active', 'ceased'].includes(journal.status) ||
      typeof journal.serial !== 'boolean' ||
      new Set(aliases).size !== aliases.length
    )
      throw Error(`Invalid journal: ${title}`);
    if (!title?.trim() || title.trim() !== title || titles.has(title))
      throw Error(`Invalid or duplicate title: ${title}`);
    titles.add(title);
    if (homepage && new URL(homepage).protocol !== 'https:')
      throw Error(`Invalid homepage: ${title}`);
    for (const name of [title, ...aliases]) {
      const key = normalize(name);
      if (!key || (names.has(key) && names.get(key) !== title))
        throw Error(`Ambiguous journal: ${name}`);
      names.set(key, title);
    }
    for (const { issn, kind } of issns) {
      const sum = [...issn.replace('-', '')].reduce(
        (total, digit, i) => total + (8 - i) * (digit === 'X' ? 10 : Number(digit)),
        0,
      );
      if (
        !/^\d{4}-\d{3}[\dX]$/.test(issn) ||
        sum % 11 ||
        numbers.has(issn) ||
        !['print', 'electronic', 'link', 'unknown'].includes(kind)
      )
        throw Error(`Invalid or duplicate ISSN: ${issn}`);
      numbers.add(issn);
    }
  }
  for (const { from, to } of lineage) {
    if (!titles.has(from) || !titles.has(to) || from === to)
      throw Error(`Invalid journal lineage: ${from}`);
  }
  const last = new Map();
  const labels = new Set();
  for (const { code, version, name, source, members, from, to } of versions) {
    const key = `${code}/${version}`;
    if (
      !/^[A-Z][A-Z0-9_-]*$/.test(code) ||
      ['ALL', 'MAINTENANCE'].includes(code) ||
      !name?.trim() ||
      !version?.trim() ||
      version === 'current' ||
      labels.has(key) ||
      new URL(source).protocol !== 'https:'
    )
      throw Error(`Invalid version: ${key}`);
    if (
      !validDate(from) ||
      (to !== null && (!validDate(to) || to < from)) ||
      (last.has(code) && (!last.get(code) || last.get(code) >= from))
    )
      throw Error(`Invalid or overlapping dates: ${key}`);
    if (
      !members.length ||
      new Set(members).size !== members.length ||
      members.some((m) => !titles.has(m))
    ) {
      throw Error(`Unknown or duplicate members: ${key}`);
    }
    labels.add(key);
    last.set(code, to);
  }
  if (!last.has('AIS') || [...last.values()].some((end) => end !== null))
    throw Error('A current edition is required for each list');
  return catalog;
}

export async function catalogTransaction(fn) {
  return withTransaction(async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('otero.catalog'))`);
    return fn(client);
  });
}

export async function catalogDiff(client, { journals, versions }) {
  const { rows } =
    await client.query(`SELECT list_code, label, valid_from::text, valid_to::text, source_url,
    array_agg(title ORDER BY position NULLS LAST, j.journal_id) AS members
    FROM journal_list_versions v LEFT JOIN journal_list_members m USING(version_id)
    LEFT JOIN journals j USING(journal_id) GROUP BY v.version_id`);
  const { rows: metadata } =
    await client.query(`SELECT j.title, j.title_short AS abbr,j.publisher,j.homepage_url AS homepage,j.status,j.is_serial AS serial,
    ARRAY(SELECT alias FROM journal_aliases a WHERE a.journal_id=j.journal_id) AS aliases,
    (SELECT json_object_agg(issn,kind) FROM journal_issns i WHERE i.journal_id=j.journal_id) AS issns FROM journals j`);
  const existing = new Map(metadata.map((row) => [row.title, row]));
  return {
    newJournals: journals.map((j) => j.title).filter((title) => !existing.has(title)),
    updatedJournals: journals
      .filter((j) => {
        const old = existing.get(j.title);
        return (
          old &&
          (['abbr', 'publisher', 'status', 'serial'].some((field) => old[field] !== j[field]) ||
            (j.homepage && old.homepage !== j.homepage) ||
            j.aliases.some((name) => !old.aliases.includes(name)) ||
            j.issns.some(({ issn, kind }) => old.issns?.[issn] !== kind))
        );
      })
      .map((j) => j.title),
    pins: (
      await client.query(
        'SELECT list_code,pinned_label FROM journal_lists WHERE pinned_label IS NOT NULL',
      )
    ).rows,
    versions: versions.flatMap((v) => {
      const old = rows.find((row) => row.list_code === v.code && row.label === v.version);
      if (
        old &&
        old.valid_from === v.from &&
        old.valid_to === v.to &&
        old.source_url === v.source &&
        JSON.stringify(old.members) === JSON.stringify(v.members)
      )
        return [];
      return [
        {
          code: v.code,
          version: v.version,
          from: v.from,
          to: v.to,
          add: v.members.filter((title) => !old?.members.includes(title)),
          remove: old?.members.filter((title) => !v.members.includes(title)) || [],
        },
      ];
    }),
  };
}

// Allocate IDs in the destination database. Never import another installation's integer keys.
export async function applyCatalog(client, { journals, lineage, versions }) {
  const { rows } = await client.query(
    `INSERT INTO journals(title,title_short,publisher,homepage_url,status,is_serial)
     SELECT title,abbr,publisher,homepage,status,serial FROM jsonb_to_recordset($1::jsonb)
       AS src(title text,abbr text,publisher text,homepage text,status text,serial boolean)
     ON CONFLICT (lower(title)) DO UPDATE SET
       title_short=EXCLUDED.title_short, publisher=EXCLUDED.publisher, status=EXCLUDED.status,
       homepage_url=coalesce(EXCLUDED.homepage_url,journals.homepage_url), is_serial=EXCLUDED.is_serial
     RETURNING title,journal_id`,
    [JSON.stringify(journals)],
  );
  const ids = new Map(rows.map((row) => [row.title, row.journal_id]));
  const aliases = [];
  const numbers = [];
  for (const j of journals) {
    const id = ids.get(j.title);
    if (!id) throw Error(`Canonical title differs in database: ${j.title}`);
    for (const alias of j.aliases) aliases.push({ alias, id });
    for (const { issn, kind } of j.issns) numbers.push({ issn, kind, id });
  }
  const assignedAliases = await client.query(
    `INSERT INTO journal_aliases(alias,journal_id)
    SELECT alias,id FROM jsonb_to_recordset($1::jsonb) AS src(alias text,id integer)
    ON CONFLICT(alias) DO UPDATE SET alias=EXCLUDED.alias WHERE journal_aliases.journal_id=EXCLUDED.journal_id RETURNING alias`,
    [JSON.stringify(aliases)],
  );
  if (assignedAliases.rowCount !== aliases.length) {
    const conflict = aliases.find(
      (a) => !assignedAliases.rows.some((row) => row.alias === a.alias),
    );
    throw Error(`Alias already assigned: ${conflict.alias}`);
  }
  const assignedNumbers = await client.query(
    `INSERT INTO journal_issns(issn,journal_id,kind)
    SELECT issn,id,kind FROM jsonb_to_recordset($1::jsonb) AS src(issn text,id integer,kind text)
    ON CONFLICT(issn) DO UPDATE SET kind=EXCLUDED.kind WHERE journal_issns.journal_id=EXCLUDED.journal_id RETURNING issn`,
    [JSON.stringify(numbers)],
  );
  if (assignedNumbers.rowCount !== numbers.length) {
    const conflict = numbers.find((n) => !assignedNumbers.rows.some((row) => row.issn === n.issn));
    throw Error(`ISSN already assigned: ${conflict.issn}`);
  }
  const ambiguous = await client.query(`SELECT key FROM (
    SELECT catalog_name(title) AS key,journal_id FROM journals
    UNION SELECT catalog_name(alias),journal_id FROM journal_aliases
    ) names GROUP BY key HAVING count(*)>1 LIMIT 1`);
  if (ambiguous.rowCount) throw Error(`Ambiguous journal: ${ambiguous.rows[0].key}`);
  for (const { from, to, relation, year } of lineage) {
    await client.query(
      `INSERT INTO journal_lineage(predecessor_id,successor_id,relation,effective_year)
      VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
      [ids.get(from), ids.get(to), relation, year],
    );
  }
  for (const v of versions) {
    await client.query(
      `INSERT INTO journal_lists(list_code,name) VALUES($1,$2)
      ON CONFLICT(list_code) DO UPDATE SET name=EXCLUDED.name`,
      [v.code, v.name],
    );
    const { rows } = await client.query(
      `INSERT INTO journal_list_versions(list_code,label,valid_from,valid_to,source_url)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT(list_code,label) DO UPDATE SET valid_from=EXCLUDED.valid_from,
      valid_to=EXCLUDED.valid_to,source_url=EXCLUDED.source_url RETURNING version_id`,
      [v.code, v.version, v.from, v.to, v.source],
    );
    const version = rows[0].version_id;
    const members = v.members.map((title) => ids.get(title));
    await client.query(
      `DELETE FROM journal_list_members WHERE version_id=$1 AND NOT journal_id=ANY($2::int[])`,
      [version, members],
    );
    await client.query(
      `INSERT INTO journal_list_members(version_id,journal_id,position)
      SELECT $1, id, ord FROM unnest($2::int[]) WITH ORDINALITY AS members(id,ord)
      ON CONFLICT(version_id,journal_id) DO UPDATE SET position=EXCLUDED.position`,
      [version, members],
    );
  }
}

export async function backfill(client, apply = false) {
  const { rows } = await client.query(`SELECT i.key, i.journal_id, m.candidate, m.conflict
    FROM items i LEFT JOIN catalog_matches m USING ("itemID")
    WHERE i."parentItemID" IS NULL AND i.deleted=0 AND
    (i.journal_id IS NULL OR m.conflict OR (m.candidate IS NOT NULL AND i.journal_id<>m.candidate))
    ORDER BY i."itemID" ${apply ? 'FOR UPDATE OF i' : ''}`);
  const matched = rows.filter((r) => !r.journal_id && r.candidate && !r.conflict);
  const review = rows.filter((r) => r.journal_id || !r.candidate || r.conflict);
  if (apply && matched.length) {
    await client.query(
      `UPDATE items i SET journal_id=m.id FROM unnest($1::text[], $2::int[]) AS m(key,id)
      WHERE i.key=m.key AND i.journal_id IS NULL`,
      [matched.map((r) => r.key), matched.map((r) => r.candidate)],
    );
  }
  return { applied: apply, matched: matched.length, review };
}

export async function migrateCatalog(client) {
  await client.query(readFileSync(path.join(directory, 'schema.sql'), 'utf8'));
  if (!(await client.query('SELECT 1 FROM journal_list_members LIMIT 1')).rowCount) {
    await applyCatalog(client, loadCatalog());
  }
  const result = await backfill(client, true);
  if (result.review.length)
    console.info(
      `[catalog] ${result.review.length} records need review. Run npm run catalog:backfill for details.`,
    );
}
