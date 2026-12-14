package store

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/TJ-IS/otero-go/internal/graph"
)

// CoauthorGraphOptions mirrors the filters accepted by /api/authors/graph.
type CoauthorGraphOptions struct {
	MinPapers             int
	MinCollaborations     int
	MaxNodes              int
	Journal               string
	YearFrom              *int
	YearTo                *int
	RequireDOIForArticles bool
}

// GraphFilterMeta is echoed in the response.
type GraphFilterMeta struct {
	MinPapers         int     `json:"minPapers"`
	MinCollaborations int     `json:"minCollaborations"`
	MaxNodes          int     `json:"maxNodes"`
	Journal           *string `json:"journal"`
	YearFrom          *int    `json:"yearFrom"`
	YearTo            *int    `json:"yearTo"`
}

// CoauthorEdge is one displayed collaboration.
type CoauthorEdge struct {
	Source  int     `json:"source"`
	Target  int     `json:"target"`
	Weight  int     `json:"weight"`
	Jaccard float64 `json:"jaccard"`
	Cosine  float64 `json:"cosine"`
}

// FullGraphMeta is the non-empty graph metadata shape used by the Node API.
type FullGraphMeta struct {
	graph.Stats
	EligibleNodeCount int             `json:"eligibleNodeCount"`
	Truncated         bool            `json:"truncated"`
	MetricScope       string          `json:"metricScope"`
	Filters           GraphFilterMeta `json:"filters"`
}

// EmptyGraphMeta is the empty graph metadata shape, whose field order differs
// from the populated shape in the existing API.
type EmptyGraphMeta struct {
	NodeCount            int             `json:"nodeCount"`
	EligibleNodeCount    int             `json:"eligibleNodeCount"`
	EdgeCount            int             `json:"edgeCount"`
	CommunityCount       int             `json:"communityCount"`
	ComponentCount       int             `json:"componentCount"`
	LargestComponentSize int             `json:"largestComponentSize"`
	IsolatedNodeCount    int             `json:"isolatedNodeCount"`
	Density              float64         `json:"density"`
	Modularity           float64         `json:"modularity"`
	Truncated            bool            `json:"truncated"`
	MetricScope          string          `json:"metricScope"`
	Filters              GraphFilterMeta `json:"filters"`
}

// CoauthorGraph is the /api/authors/graph payload.
type CoauthorGraph struct {
	Nodes       []graph.Node      `json:"nodes"`
	Edges       []CoauthorEdge    `json:"edges"`
	Communities []graph.Community `json:"communities"`
	Meta        any               `json:"meta"`
}

func (o CoauthorGraphOptions) filterMeta() GraphFilterMeta {
	meta := GraphFilterMeta{
		MinPapers:         o.MinPapers,
		MinCollaborations: o.MinCollaborations,
		MaxNodes:          o.MaxNodes,
		YearFrom:          o.YearFrom,
		YearTo:            o.YearTo,
	}
	if o.Journal != "" {
		journal := o.Journal
		meta.Journal = &journal
	}
	return meta
}

func emptyCoauthorGraph(opts CoauthorGraphOptions) *CoauthorGraph {
	return &CoauthorGraph{
		Nodes:       []graph.Node{},
		Edges:       []CoauthorEdge{},
		Communities: []graph.Community{},
		Meta: EmptyGraphMeta{
			EligibleNodeCount: 0,
			MetricScope:       "displayed-network",
			Filters:           opts.filterMeta(),
		},
	}
}

// GetCoauthorGraph builds the basket-scoped co-authorship graph.
func (s *Store) GetCoauthorGraph(ctx context.Context, opts CoauthorGraphOptions) (*CoauthorGraph, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	authorTypeID := 0
	if err := s.pool.QueryRow(ctx,
		`SELECT "creatorTypeID" FROM "creatorTypes" WHERE "creatorType"='author'`).Scan(&authorTypeID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return emptyCoauthorGraph(opts), nil
		}
		return nil, err
	}

	p := &queryParams{}
	where := []string{"i.deleted = 0", `i."parentItemID" IS NULL`}
	where, ok := appendGraphScope(where, p, ids, opts)
	if !ok {
		return emptyCoauthorGraph(opts), nil
	}
	authorParam := p.add(authorTypeID)
	minPapersParam := p.add(opts.MinPapers)
	maxNodesParam := p.add(opts.MaxNodes)

	candidateSQL := fmt.Sprintf(`
      SELECT c."creatorID", COALESCE(c."firstName",''), COALESCE(c."lastName",''),
             c."fieldMode", COUNT(DISTINCT ic."itemID")::int AS "paperCount",
             COUNT(*) OVER()::int AS "eligibleCount"
      FROM "itemCreators" ic
      JOIN creators c ON c."creatorID"=ic."creatorID"
      JOIN items i ON i."itemID"=ic."itemID"
      WHERE ic."creatorTypeID"=%s AND %s
      GROUP BY c."creatorID"
      HAVING COUNT(DISTINCT ic."itemID") >= %s
      ORDER BY "paperCount" DESC, c."creatorID" ASC
      LIMIT %s`, authorParam, strings.Join(where, " AND "), minPapersParam, maxNodesParam)
	rows, err := s.pool.Query(ctx, candidateSQL, p.values...)
	if err != nil {
		return nil, err
	}

	type candidate struct {
		graph.InputNode
		First, Last string
		Mode        int
	}
	candidates := make([]candidate, 0, opts.MaxNodes)
	eligibleCount := 0
	for rows.Next() {
		var item candidate
		if err := rows.Scan(&item.ID, &item.First, &item.Last, &item.Mode, &item.PaperCount, &eligibleCount); err != nil {
			rows.Close()
			return nil, err
		}
		item.Name = creatorDisplayName(item.First, item.Last, item.Mode)
		candidates = append(candidates, item)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	if len(candidates) == 0 {
		return emptyCoauthorGraph(opts), nil
	}

	nodeInputs := make([]graph.InputNode, len(candidates))
	paperCounts := make(map[int]int, len(candidates))
	candidateIDs := make([]int, len(candidates))
	for index, item := range candidates {
		nodeInputs[index] = item.InputNode
		paperCounts[item.ID] = item.PaperCount
		candidateIDs[index] = item.ID
	}

	edgeParams := &queryParams{}
	edgeWhere := []string{"i.deleted = 0", `i."parentItemID" IS NULL`}
	edgeWhere, ok = appendGraphScope(edgeWhere, edgeParams, ids, opts)
	if !ok {
		return emptyCoauthorGraph(opts), nil
	}
	authorParam = edgeParams.add(authorTypeID)
	idsParam := edgeParams.add(candidateIDs)
	minCollabParam := edgeParams.add(opts.MinCollaborations)
	edgeSQL := fmt.Sprintf(`
      SELECT ic1."creatorID", ic2."creatorID", COUNT(DISTINCT ic1."itemID")::int
      FROM "itemCreators" ic1
      JOIN "itemCreators" ic2
        ON ic1."itemID"=ic2."itemID" AND ic1."creatorID" < ic2."creatorID"
      JOIN items i ON i."itemID"=ic1."itemID"
      WHERE ic1."creatorTypeID"=%s AND ic2."creatorTypeID"=%s
        AND ic1."creatorID"=ANY(%s::int[]) AND ic2."creatorID"=ANY(%s::int[])
        AND %s
      GROUP BY ic1."creatorID", ic2."creatorID"
      HAVING COUNT(DISTINCT ic1."itemID") >= %s
      ORDER BY COUNT(DISTINCT ic1."itemID") DESC, ic1."creatorID" ASC, ic2."creatorID" ASC`,
		authorParam, authorParam, idsParam, idsParam, strings.Join(edgeWhere, " AND "), minCollabParam)
	edgeRows, err := s.pool.Query(ctx, edgeSQL, edgeParams.values...)
	if err != nil {
		return nil, err
	}
	edges := make([]CoauthorEdge, 0)
	inputEdges := make([]graph.InputEdge, 0)
	for edgeRows.Next() {
		var edge CoauthorEdge
		if err := edgeRows.Scan(&edge.Source, &edge.Target, &edge.Weight); err != nil {
			edgeRows.Close()
			return nil, err
		}
		sourcePapers := paperCounts[edge.Source]
		targetPapers := paperCounts[edge.Target]
		union := sourcePapers + targetPapers - edge.Weight
		if union > 0 {
			edge.Jaccard = round6(float64(edge.Weight) / float64(union))
		}
		if sourcePapers > 0 && targetPapers > 0 {
			edge.Cosine = round6(float64(edge.Weight) / math.Sqrt(float64(sourcePapers*targetPapers)))
		}
		edges = append(edges, edge)
		inputEdges = append(inputEdges, graph.InputEdge{
			Source: edge.Source, Target: edge.Target, Weight: edge.Weight,
		})
	}
	if err := edgeRows.Err(); err != nil {
		edgeRows.Close()
		return nil, err
	}
	edgeRows.Close()

	analysis := graph.Analyze(nodeInputs, inputEdges)
	if eligibleCount < len(candidates) {
		eligibleCount = len(candidates)
	}
	return &CoauthorGraph{
		Nodes:       analysis.Nodes,
		Edges:       edges,
		Communities: analysis.Communities,
		Meta: FullGraphMeta{
			Stats:             analysis.Stats,
			EligibleNodeCount: eligibleCount,
			Truncated:         eligibleCount > len(candidates),
			MetricScope:       "displayed-network",
			Filters:           opts.filterMeta(),
		},
	}, nil
}

func appendGraphScope(where []string, p *queryParams, ids *SchemaIDs, opts CoauthorGraphOptions) ([]string, bool) {
	journalList := []string{}
	if opts.Journal != "" {
		journalList = []string{opts.Journal}
	} else if opts.Journal == "" {
		journalList = BasketJournals
	}
	if len(journalList) > 0 {
		if ids.PublicationTitle == 0 {
			return where, false
		}
		fieldParam := p.add(ids.PublicationTitle)
		valueParams := make([]string, len(journalList))
		for index, journal := range journalList {
			valueParams[index] = p.add(journal)
		}
		where = append(where, fmt.Sprintf(`EXISTS (
          SELECT 1 FROM "itemData" d
          JOIN "itemDataValues" v ON v."valueID"=d."valueID"
          WHERE d."itemID"=i."itemID" AND d."fieldID"=%s AND v.value IN (%s)
        )`, fieldParam, strings.Join(valueParams, ",")))
	}
	if opts.YearFrom != nil || opts.YearTo != nil {
		if ids.Date == 0 {
			return where, false
		}
		dateParam := p.add(ids.Date)
		conditions := make([]string, 0, 2)
		yearExpr := `SUBSTRING(v.value FROM '(1[5-9][0-9]{2}|20[0-9]{2})')`
		if opts.YearFrom != nil {
			conditions = append(conditions, fmt.Sprintf(`%s::int >= %s`, yearExpr, p.add(*opts.YearFrom)))
		}
		if opts.YearTo != nil {
			conditions = append(conditions, fmt.Sprintf(`%s::int <= %s`, yearExpr, p.add(*opts.YearTo)))
		}
		where = append(where, fmt.Sprintf(`EXISTS (
          SELECT 1 FROM "itemData" d
          JOIN "itemDataValues" v ON v."valueID"=d."valueID"
          WHERE d."itemID"=i."itemID" AND d."fieldID"=%s AND %s
        )`, dateParam, strings.Join(conditions, " AND ")))
	}
	if opts.RequireDOIForArticles && ids.JournalArticle != 0 {
		if ids.DOI == 0 {
			where = append(where, fmt.Sprintf(`i."itemTypeID" <> %s`, p.add(ids.JournalArticle)))
		} else {
			typeParam := p.add(ids.JournalArticle)
			doiParam := p.add(ids.DOI)
			where = append(where, fmt.Sprintf(`(
              i."itemTypeID" <> %s
              OR EXISTS (
                SELECT 1 FROM "itemData" doi_d
                JOIN "itemDataValues" doi_v ON doi_v."valueID"=doi_d."valueID"
                WHERE doi_d."itemID"=i."itemID" AND doi_d."fieldID"=%s
                  AND BTRIM(doi_v.value) <> ''
              )
            )`, typeParam, doiParam))
		}
	}
	return where, true
}

func round6(value float64) float64 {
	return math.Round(value*1e6) / 1e6
}
