package catalog

import (
	"context"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
)

func Lock(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('otero.catalog'))`)
	return err
}

// Initialize upgrades pre-v11 installations under the migration transaction.
func Initialize(ctx context.Context, tx pgx.Tx) error {
	sql, err := files.ReadFile("schema.sql")
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, string(sql)); err != nil {
		return err
	}
	var populated bool
	if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM journal_list_members)").Scan(&populated); err != nil {
		return err
	}
	if !populated {
		c, err := Load()
		if err != nil {
			return err
		}
		if err = c.Apply(ctx, tx); err != nil {
			return err
		}
	}
	_, err = Backfill(ctx, tx, true)
	return err
}

func (c *Catalog) Apply(ctx context.Context, tx pgx.Tx) error {
	rows, err := tx.Query(ctx, `INSERT INTO journals(title,title_short,publisher,homepage_url,status,is_serial)
     SELECT title,abbr,publisher,homepage,status,serial FROM jsonb_to_recordset($1::jsonb)
       AS src(title text,abbr text,publisher text,homepage text,status text,serial boolean)
     ON CONFLICT (lower(title)) DO UPDATE SET
       title_short=EXCLUDED.title_short, publisher=EXCLUDED.publisher, status=EXCLUDED.status,
       homepage_url=coalesce(EXCLUDED.homepage_url,journals.homepage_url), is_serial=EXCLUDED.is_serial
     RETURNING title,journal_id`, c.Journals)
	if err != nil {
		return err
	}
	ids := map[string]int{}
	var title string
	var id int
	_, err = pgx.ForEachRow(rows, []any{&title, &id}, func() error { ids[title] = id; return nil })
	if err != nil {
		return err
	}
	aliases := []map[string]any{}
	numbers := []map[string]any{}
	for _, j := range c.Journals {
		id, ok := ids[j.Title]
		if !ok {
			return fmt.Errorf("canonical title differs in database: %s", j.Title)
		}
		for _, alias := range j.Aliases {
			aliases = append(aliases, map[string]any{"alias": alias, "id": id})
		}
		for _, n := range j.ISSNs {
			numbers = append(numbers, map[string]any{"issn": n.ISSN, "kind": n.Kind, "id": id})
		}
	}
	assigned, err := tx.Exec(ctx, `INSERT INTO journal_aliases(alias,journal_id)
    SELECT alias,id FROM jsonb_to_recordset($1::jsonb) AS src(alias text,id integer)
    ON CONFLICT(alias) DO UPDATE SET alias=EXCLUDED.alias WHERE journal_aliases.journal_id=EXCLUDED.journal_id RETURNING alias`, aliases)
	if err != nil {
		return err
	}
	if assigned.RowsAffected() != int64(len(aliases)) {
		return errors.New("alias already assigned to another journal")
	}
	assigned, err = tx.Exec(ctx, `INSERT INTO journal_issns(issn,journal_id,kind)
    SELECT issn,id,kind FROM jsonb_to_recordset($1::jsonb) AS src(issn text,id integer,kind text)
    ON CONFLICT(issn) DO UPDATE SET kind=EXCLUDED.kind WHERE journal_issns.journal_id=EXCLUDED.journal_id RETURNING issn`, numbers)
	if err != nil {
		return err
	}
	if assigned.RowsAffected() != int64(len(numbers)) {
		return errors.New("ISSN already assigned to another journal")
	}
	var ambiguous string
	err = tx.QueryRow(ctx, `SELECT key FROM (
    SELECT catalog_name(title) AS key,journal_id FROM journals
    UNION SELECT catalog_name(alias),journal_id FROM journal_aliases
    ) names GROUP BY key HAVING count(*)>1 LIMIT 1`).Scan(&ambiguous)
	if err == nil {
		return fmt.Errorf("ambiguous journal: %s", ambiguous)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	for _, l := range c.Lineage {
		if _, err = tx.Exec(ctx, `INSERT INTO journal_lineage(predecessor_id,successor_id,relation,effective_year)
      VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, ids[l.From], ids[l.To], l.Relation, l.Year); err != nil {
			return err
		}
	}
	for _, v := range c.Versions {
		if _, err = tx.Exec(ctx, `INSERT INTO journal_lists(list_code,name) VALUES($1,$2)
      ON CONFLICT(list_code) DO UPDATE SET name=EXCLUDED.name`, v.Code, v.Name); err != nil {
			return err
		}
		var version int
		if err = tx.QueryRow(ctx, `INSERT INTO journal_list_versions(list_code,label,valid_from,valid_to,source_url)
      VALUES($1,$2,$3::text::date,$4::text::date,$5) ON CONFLICT(list_code,label) DO UPDATE SET valid_from=EXCLUDED.valid_from,
      valid_to=EXCLUDED.valid_to,source_url=EXCLUDED.source_url RETURNING version_id`, v.Code, v.Version, v.From, v.To, v.Source).Scan(&version); err != nil {
			return err
		}
		members := make([]int, len(v.Members))
		for i, name := range v.Members {
			members[i] = ids[name]
		}
		if _, err = tx.Exec(ctx, `DELETE FROM journal_list_members WHERE version_id=$1 AND NOT journal_id=ANY($2::int[])`, version, members); err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO journal_list_members(version_id,journal_id,position)
      SELECT $1, id, ord FROM unnest($2::int[]) WITH ORDINALITY AS members(id,ord)
      ON CONFLICT(version_id,journal_id) DO UPDATE SET position=EXCLUDED.position`, version, members); err != nil {
			return err
		}
	}
	return nil
}

func Pin(ctx context.Context, tx pgx.Tx, code, version string) error {
	tag, err := tx.Exec(ctx, `UPDATE journal_lists l SET pinned_label=NULLIF($2,'current')
 WHERE list_code=upper($1) AND EXISTS(SELECT FROM journal_list_versions v WHERE v.list_code=l.list_code
 AND CASE WHEN $2='current' THEN v.valid_to IS NULL ELSE v.label=$2 END)`, code, version)
	if err == nil && tag.RowsAffected() == 0 {
		return fmt.Errorf("unknown list or version %s/%s", code, version)
	}
	return err
}

type Candidate struct {
	Key       string `json:"key"`
	JournalID *int   `json:"journal_id"`
	Candidate *int   `json:"candidate"`
	Conflict  *bool  `json:"conflict"`
}
type Report struct {
	Applied bool        `json:"applied"`
	Matched int         `json:"matched"`
	Review  []Candidate `json:"review"`
}

func Backfill(ctx context.Context, tx pgx.Tx, apply bool) (Report, error) {
	query := `SELECT i.key, i.journal_id, m.candidate, m.conflict
    FROM items i LEFT JOIN catalog_matches m USING ("itemID")
    WHERE i."parentItemID" IS NULL AND i.deleted=0 AND
    (i.journal_id IS NULL OR m.conflict OR (m.candidate IS NOT NULL AND i.journal_id<>m.candidate))
    ORDER BY i."itemID"`
	if apply {
		query += " FOR UPDATE OF i"
	}
	report := Report{Applied: apply, Review: []Candidate{}}
	rows, err := tx.Query(ctx, query)
	if err != nil {
		return report, err
	}
	defer rows.Close()
	var keys []string
	var ids []int
	for rows.Next() {
		var r Candidate
		if err := rows.Scan(&r.Key, &r.JournalID, &r.Candidate, &r.Conflict); err != nil {
			return report, err
		}
		if r.JournalID != nil || r.Candidate == nil || r.Conflict != nil && *r.Conflict {
			report.Review = append(report.Review, r)
			continue
		}
		keys = append(keys, r.Key)
		ids = append(ids, *r.Candidate)
	}
	if err = rows.Err(); err != nil {
		return report, err
	}
	report.Matched = len(keys)
	if apply && len(keys) > 0 {
		_, err = tx.Exec(ctx, `UPDATE items i SET journal_id=m.id FROM unnest($1::text[], $2::int[]) AS m(key,id)
      WHERE i.key=m.key AND i.journal_id IS NULL`, keys, ids)
	}
	return report, err
}
