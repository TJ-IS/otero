package cli

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"slices"
	"strings"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/fulltext"
	"github.com/TJ-IS/otero-go/internal/ingest"
	"github.com/TJ-IS/otero-go/internal/llm"
	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/store"
)

type metadataJob struct {
	batchOptions
	action, method, phase    string
	threshold, typeThreshold float64
	overwrite                bool
	service                  llm.Service
}

func runMetadata(ctx context.Context, db *store.Store, cfg *config.Config, args []string) error {
	if len(args) == 0 || !slices.Contains([]string{"repair", "repair-doi", "extract", "abstracts", "enrich"}, args[0]) {
		return errors.New("expected metadata repair|repair-doi|extract|abstracts|enrich")
	}
	job := metadataJob{action: args[0], phase: "all", method: "rules", threshold: 0.8, typeThreshold: 0.9}
	f := flag.NewFlagSet("metadata "+job.action, flag.ContinueOnError)
	workers := 1
	switch job.action {
	case "abstracts":
		f.StringVar(&job.method, "method", "rules", "rules or llm")
		workers = 3
	case "repair":
		f.StringVar(&job.phase, "phase", "all", "2 (DOI), 3 (Crossref), 4 (author fallback) or all")
	case "extract":
		workers = 4
		f.Float64Var(&job.typeThreshold, "type-threshold", 0.9, "type confidence")
		f.BoolVar(&job.overwrite, "overwrite", false, "overwrite existing fields")
	case "enrich":
		workers = 10
		f.IntVar(&job.delayMS, "delay", 200, "milliseconds between Crossref batches")
	}
	f.Float64Var(&job.threshold, "threshold", 0.8, "minimum field confidence")
	only := f.String("keys", "", "comma-separated item keys")
	job.flags(f, workers)
	if err := job.parse(f, args[1:]); err != nil {
		return err
	}
	if job.method != "rules" && job.method != "llm" {
		return errors.New("invalid abstract method")
	}
	for _, p := range strings.Split(job.phase, ",") {
		if !slices.Contains([]string{"2", "3", "4", "all"}, p) {
			return fmt.Errorf("invalid repair phase %q", p)
		}
	}
	for _, n := range []float64{job.threshold, job.typeThreshold} {
		if n < 0 || n > 1 || math.IsNaN(n) {
			return errors.New("confidence must be between 0 and 1")
		}
	}
	var selected []string
	if *only != "" {
		for _, key := range strings.Split(*only, ",") {
			if strings.TrimSpace(key) == "" {
				return errors.New("empty item key")
			}
			selected = append(selected, strings.TrimSpace(key))
		}
	}
	scopes, err := db.Scopes(ctx, "ais")
	if err != nil {
		return err
	}
	ctx = store.WithScope(ctx, scopes[0])
	keys, err := db.JobKeys(ctx, job.action, "", selected, job.limit, false)
	if err != nil {
		return err
	}
	job.service = llm.Service{
		DB: db, Config: cfg.LLM,
		Client: llm.New(cfg.LLM.BaseURL, cfg.LLM.APIKey, cfg.LLM.Model, cfg.LLM.Timeout),
		Log:    slog.Default(), Content: fulltext.Reader{DB: db},
	}
	if (job.action == "extract" || job.method == "llm") && !job.service.Client.Configured() {
		return errors.New("OPENAI_API_KEY is required for LLM extraction")
	}
	if job.action != "enrich" {
		job.service.Content.Objects, err = OpenStorage(cfg)
		if err != nil {
			return err
		}
	}
	return job.run(ctx, job.action, keys, func(key string) (any, error) { return job.process(ctx, key) })
}

func (j metadataJob) process(ctx context.Context, key string) (any, error) {
	svc := j.service
	if j.action == "extract" {
		result, err := svc.Extract(ctx, key)
		if err != nil {
			return nil, err
		}
		if !j.apply {
			return result, nil
		}
		return svc.Apply(ctx, key, result, j.threshold, j.threshold, j.typeThreshold, j.overwrite)
	}
	item, err := svc.DB.GetInternalItemByKey(ctx, key)
	if err != nil {
		return nil, err
	}
	change := store.ItemMutation{Fields: store.NewOrderedObject()}
	switch j.action {
	case "abstracts":
		old, _ := item.Fields.Get("abstractNote")
		if !metadata.Placeholder(old) {
			return "existing abstract", nil
		}
		abstract, err := j.abstract(ctx, key)
		if err != nil {
			return nil, err
		}
		if abstract != "" {
			change.Fields.Set("abstractNote", abstract)
		}
	case "repair-doi":
		header, doi, err := svc.HeaderFooter(ctx, key)
		if err != nil {
			return nil, err
		}
		current, _ := item.Fields.Get("DOI")
		if doi != "" && current != doi && (current == "" || strings.HasPrefix(doi, current)) {
			change.Fields.Set("DOI", doi)
			current = doi
		}
		if current != "" && item.JournalID == 0 {
			if journal := metadata.HeaderJournal(header, store.CurrentScope(ctx).Names()); journal != "" {
				change.Fields.Set("publicationTitle", journal)
			}
		}
	case "repair", "enrich":
		change, err = j.crossref(ctx, item)
		if err != nil {
			return nil, err
		}
	}
	if change.Fields.Len() == 0 && change.ItemType == "" && len(change.Creators) == 0 {
		return "skipped", nil
	}
	if j.apply {
		if _, err = svc.DB.UpdateItem(ctx, key, change); err != nil {
			return change, err
		}
	}
	return change, nil
}

func (j metadataJob) abstract(ctx context.Context, key string) (string, error) {
	if j.method == "llm" {
		result, err := j.service.Extract(ctx, key)
		if err != nil {
			return "", err
		}
		for _, field := range result.Fields {
			if field.Field == "abstractNote" && field.Confidence >= j.threshold {
				return field.Value, nil
			}
		}
		return "", nil
	}
	row, err := j.service.DB.FullTextForReader(ctx, key, true)
	if err != nil || row == nil {
		return "", err
	}
	blocks, _, blockErr := j.service.Content.Blocks(ctx, key)
	markdown, markdownErr := j.service.Markdown(ctx, key)
	plain := ""
	if row.PlainText != nil {
		plain = *row.PlainText
	}
	if plain == "" && blockErr != nil && markdownErr != nil {
		return "", errors.Join(blockErr, markdownErr)
	}
	return metadata.Abstract(blocks, markdown, plain), nil
}

func (j metadataJob) crossref(ctx context.Context, item *store.ItemJSON) (store.ItemMutation, error) {
	change := store.ItemMutation{Fields: store.NewOrderedObject()}
	current, _ := item.Fields.Get("DOI")
	doi := metadata.RepairDOI(current)
	phase := func(id string) bool { return j.phase == "all" || slices.Contains(strings.Split(j.phase, ","), id) }
	if j.action == "repair" && phase("2") && doi != "" && current != doi {
		change.Fields.Set("DOI", doi)
	}
	repairFields := phase("3") && (j.action == "enrich" || metadata.NeedsRepair(item))
	recoverAuthors := j.action == "repair" && phase("4") && len(item.Creators) == 0
	if doi != "" && (repairFields || recoverAuthors) {
		message, err := metadata.FetchCrossref(ctx, doi)
		if err != nil && (j.action == "enrich" || !errors.Is(err, metadata.CrossrefStatus(http.StatusNotFound))) {
			return change, err
		}
		mapped := metadata.MapCrossref(message)
		candidate := ingest.Mutation("crossref", mapped)
		if j.action == "enrich" {
			if len(candidate.Creators) == 0 {
				candidate.Creators = nil
			}
			return candidate, nil
		}
		for _, name := range candidate.Fields.Keys() {
			value, _ := candidate.Fields.Get(name)
			old, _ := item.Fields.Get(name)
			if repairFields && metadata.RepairField(name, old, value) {
				if name == "DOI" {
					value = metadata.RepairDOI(value)
				}
				change.Fields.Set(name, value)
			}
		}
		if metadata.BrokenAuthors(item.Creators) && len(candidate.Creators) > 0 {
			change.Creators = candidate.Creators
		}
	}
	if recoverAuthors && len(change.Creators) == 0 && j.service.Client.Configured() {
		row, err := j.service.DB.FullTextStatus(ctx, item.Key)
		if err != nil {
			return change, err
		}
		if row == nil || row.State != "done" {
			return change, nil
		}
		result, err := j.service.Extract(ctx, item.Key)
		if err != nil {
			return change, err
		}
		for _, author := range result.Creators {
			if author.Confidence < j.threshold {
				return change, nil
			}
		}
		for _, author := range result.Creators {
			change.Creators = append(change.Creators, store.CreatorInput{FirstName: &author.FirstName, LastName: &author.LastName, CreatorType: author.CreatorType, FieldMode: author.FieldMode, OrderIndex: author.OrderIndex})
		}
	}
	return change, nil
}
