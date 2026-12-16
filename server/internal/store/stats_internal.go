package store

import (
	"context"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// YearCount is one point in the publication-year histogram.
type YearCount struct {
	Year  int `json:"year"`
	Count int `json:"count"`
}

// JournalYears is one row of /api/stats/journals.
type JournalYears struct {
	Name      string      `json:"name"`
	ItemCount int         `json:"itemCount"`
	Years     []YearCount `json:"years"`
}

// IngestionActivity is one hour bucket of /api/stats/ingestion.
type IngestionActivity struct {
	Hour      string `json:"hour"`
	Submitted int    `json:"submitted"`
	Completed int    `json:"completed"`
}

var plausibleYear = regexp.MustCompile(`\b(1[5-9]|20)[0-9]{2}\b`)

func extractYear(value string) *int {
	m := plausibleYear.FindString(value)
	if m == "" {
		return nil
	}
	year, _ := strconv.Atoi(m)
	max := time.Now().Year() + 1
	if year < 1990 || year > max {
		return nil
	}
	return &year
}

// GetPublicationYearHistogram ports getPublicationYearHistogram().
func (s *Store) GetPublicationYearHistogram(ctx context.Context) ([]YearCount, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	if ids.Date == 0 {
		return []YearCount{}, nil
	}
	p := &queryParams{}
	var where []string
	where = append(where, fmt.Sprintf(`d."fieldID" = %s`, p.add(ids.Date)))
	where = append(where, visiblePredicate(ctx, p))
	rows, err := s.pool.Query(ctx, fmt.Sprintf(`
      SELECT v.value
      FROM "itemData" d
      JOIN "itemDataValues" v ON v."valueID" = d."valueID"
      JOIN items i ON i."itemID" = d."itemID"
      WHERE %s`, strings.Join(where, " AND ")), p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	counts := map[int]int{}
	for rows.Next() {
		var value string
		if err := rows.Scan(&value); err != nil {
			return nil, err
		}
		if year := extractYear(value); year != nil {
			counts[*year]++
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	years := make([]int, 0, len(counts))
	for year := range counts {
		years = append(years, year)
	}
	sort.Ints(years)
	out := make([]YearCount, 0, len(years))
	for _, year := range years {
		out = append(out, YearCount{Year: year, Count: counts[year]})
	}
	return out, nil
}

// GetJournalBreakdown ports getJournalBreakdown().
func (s *Store) GetJournalBreakdown(ctx context.Context) ([]JournalYears, error) {
	journals, err := s.ListJournals(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	rows, err := s.pool.Query(ctx, `SELECT coalesce(j.title,''),substring(v.value from '(1[5-9][0-9]{2}|20[0-9]{2})'),count(*)::int
      FROM items i LEFT JOIN journals j USING(journal_id)
      JOIN "itemData" d USING("itemID") JOIN fields f USING("fieldID") JOIN "itemDataValues" v USING("valueID")
      WHERE f."fieldName"='date' AND `+visiblePredicate(ctx, p)+` GROUP BY 1,2 ORDER BY 2`, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]JournalYears, len(journals))
	index := map[string]int{}
	for i, j := range journals {
		out[i] = JournalYears{Name: j.Name, ItemCount: j.ItemCount, Years: []YearCount{}}
		index[j.Name] = i
	}
	for rows.Next() {
		var title string
		var raw *string
		var count int
		if err := rows.Scan(&title, &raw, &count); err != nil {
			return nil, err
		}
		if raw == nil {
			continue
		}
		year := extractYear(*raw)
		if year == nil {
			continue
		}
		pos, ok := index[title]
		if !ok {
			pos, ok = index[Unfiled]
		}
		if !ok {
			continue
		}
		years := out[pos].Years
		if len(years) > 0 && years[len(years)-1].Year == *year {
			years[len(years)-1].Count += count
		} else {
			out[pos].Years = append(years, YearCount{Year: *year, Count: count})
		}
	}
	return out, rows.Err()
}

// GetFullTextStatusCounts counts documents visible in the selected journal scope.
func (s *Store) GetFullTextStatusCounts(ctx context.Context) (map[string]int, error) {
	p := &queryParams{}
	return s.queryFullTextCounts(ctx, `
		SELECT state, COUNT(*)::int FROM "itemFullText" JOIN items i USING("itemID")
		WHERE `+visiblePredicate(ctx, p)+` GROUP BY state`, p.values...)
}

func (s *Store) queryFullTextCounts(ctx context.Context, query string, args ...any) (map[string]int, error) {
	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var state string
		var count int
		if err := rows.Scan(&state, &count); err != nil {
			return nil, err
		}
		out[state] = count
	}
	return out, rows.Err()
}

// GetIngestionActivity ports getIngestionActivity().
func (s *Store) GetIngestionActivity(ctx context.Context) ([]IngestionActivity, error) {
	submitted, err := s.hourlyCounts(ctx, "submittedAt")
	if err != nil {
		return nil, err
	}
	completed, err := s.hourlyCounts(ctx, "completedAt")
	if err != nil {
		return nil, err
	}
	byHour := map[string]*IngestionActivity{}
	for hour, n := range submitted {
		byHour[hour] = &IngestionActivity{Hour: hour, Submitted: n}
	}
	for hour, n := range completed {
		if row := byHour[hour]; row != nil {
			row.Completed = n
		} else {
			byHour[hour] = &IngestionActivity{Hour: hour, Completed: n}
		}
	}
	hours := make([]string, 0, len(byHour))
	for hour := range byHour {
		hours = append(hours, hour)
	}
	sort.Strings(hours)
	out := make([]IngestionActivity, 0, len(hours))
	for _, hour := range hours {
		out = append(out, *byHour[hour])
	}
	return out, nil
}

func (s *Store) hourlyCounts(ctx context.Context, column string) (map[string]int, error) {
	p := &queryParams{}
	rows, err := s.pool.Query(ctx, fmt.Sprintf(`
      SELECT substring("%s" from 1 for 13) || ':00' AS hour, COUNT(*)::int
      FROM "itemFullText" JOIN items i USING("itemID")
      WHERE %s AND "%s" IS NOT NULL AND length("%s") >= 13
      GROUP BY hour`, column, visiblePredicate(ctx, p), column, column), p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var hour string
		var n int
		if err := rows.Scan(&hour, &n); err != nil {
			return nil, err
		}
		out[hour] = n
	}
	return out, rows.Err()
}

func (scope *Scope) targetPath() string {
	if configured := os.Getenv("OTERO_TARGET_DOIS_PATH_" + strings.ToUpper(scope.Code)); configured != "" {
		return configured
	}
	if scope.Code == "ais" {
		return targetDoiPath()
	}
	return ""
}

func (scope *Scope) HasTargets() bool {
	file, err := os.Stat(scope.targetPath())
	return err == nil && file.Mode().IsRegular() && file.Size() > 0
}

func targetDoiPath() string {
	if explicit := os.Getenv("OTERO_TARGET_DOIS_PATH"); explicit != "" {
		return explicit
	}
	dir, _ := os.Getwd()
	for i := 0; i < 8; i++ {
		candidate := filepath.Join(dir, "target_dois.txt")
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return "target_dois.txt"
}

func targetDoiKeys(ctx context.Context) []string {
	raw, err := os.ReadFile(CurrentScope(ctx).targetPath())
	if err != nil {
		return nil
	}
	var targetDois []string
	seen := map[string]bool{}
	for _, line := range strings.Split(string(raw), "\n") {
		key := doiCompareKey(line)
		if key == "" || seen[key] {
			continue
		}
		seen[key] = true
		targetDois = append(targetDois, key)
	}
	return targetDois
}

func doiCompareKey(doi string) string {
	return strings.ToLower(NormalizeDOI(doi))
}

// DoiCoverage is the /api/stats/doi-coverage payload.
type DoiCoverage struct {
	TargetTotal    int     `json:"targetTotal"`
	CollectedTotal int     `json:"collectedTotal"`
	Intersection   int     `json:"intersection"`
	TargetOnly     int     `json:"targetOnly"`
	CollectedOnly  int     `json:"collectedOnly"`
	CoveragePct    float64 `json:"coveragePct"`
}

func (s *Store) collectedDoiKeys(ctx context.Context) (map[string]bool, error) {
	dois, err := s.AllItemDois(ctx)
	if err != nil {
		return nil, err
	}
	keys := map[string]bool{}
	for _, doi := range dois {
		if key := doiCompareKey(doi); key != "" {
			keys[key] = true
		}
	}
	return keys, nil
}

// GetDoiCoverageStats ports getDoiCoverageStats().
func (s *Store) GetDoiCoverageStats(ctx context.Context) (*DoiCoverage, error) {
	targets := targetDoiKeys(ctx)
	collected, err := s.collectedDoiKeys(ctx)
	if err != nil {
		return nil, err
	}
	intersection := 0
	for _, key := range targets {
		if collected[key] {
			intersection++
		}
	}
	targetTotal := len(targets)
	collectedTotal := len(collected)
	pct := 0.0
	if targetTotal > 0 {
		pct = math.Round(float64(intersection)/float64(targetTotal)*1000) / 10
	}
	return &DoiCoverage{
		TargetTotal: targetTotal, CollectedTotal: collectedTotal, Intersection: intersection,
		TargetOnly: targetTotal - intersection, CollectedOnly: collectedTotal - intersection,
		CoveragePct: pct,
	}, nil
}

type libraryDoiMeta struct {
	Journal string
	Year    *int
}

func (s *Store) libraryDoiMeta(ctx context.Context) (map[string]libraryDoiMeta, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	out := map[string]libraryDoiMeta{}
	if ids.DOI == 0 {
		return out, nil
	}
	p := &queryParams{values: []any{ids.DOI, ids.Date}}
	rows, err := s.pool.Query(ctx, `SELECT v_doi.value, j.title, v_date.value
      FROM "itemData" d_doi JOIN "itemDataValues" v_doi ON v_doi."valueID"=d_doi."valueID"
      JOIN items i ON i."itemID"=d_doi."itemID" LEFT JOIN journals j USING(journal_id)
      LEFT JOIN "itemData" d_date ON d_date."itemID"=i."itemID" AND d_date."fieldID"=$2
      LEFT JOIN "itemDataValues" v_date ON v_date."valueID"=d_date."valueID"
      WHERE d_doi."fieldID"=$1 AND `+visiblePredicate(ctx, p), p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var doi string
		var pub, date *string
		if err := rows.Scan(&doi, &pub, &date); err != nil {
			return nil, err
		}
		key := doiCompareKey(doi)
		if key == "" {
			continue
		}
		if _, exists := out[key]; exists {
			continue
		}
		title := ""
		if pub != nil {
			title = *pub
		}
		journal := Unfiled
		if CurrentScope(ctx).Contains(title) {
			journal = title
		}
		var year *int
		if date != nil {
			year = extractYear(*date)
		}
		if year == nil {
			year = inferYearFromDoi(key)
		}
		out[key] = libraryDoiMeta{Journal: journal, Year: year}
	}
	return out, rows.Err()
}

func inferJournalFromDoi(doi string) string {
	d := strings.ToLower(strings.TrimSpace(doi))
	switch {
	case strings.HasPrefix(d, "10.1177/02683962") || strings.Contains(d, "10.1080/0268396") ||
		strings.Contains(d, "/0268-3962") || strings.Contains(d, "10.1057/jit.") ||
		strings.Contains(d, "10.1057/palgrave.jit") || strings.Contains(d, "10.1057/s41265"):
		return "Journal of Information Technology"
	case strings.Contains(d, "0960085x") || strings.Contains(d, "10.1057/ejis.") ||
		strings.Contains(d, "10.1057/palgrave.ejis") || strings.Contains(d, "10.1057/s41303") ||
		strings.Contains(d, "10.1038/sj.ejis"):
		return "European Journal of Information Systems"
	case strings.Contains(d, "10.1111/isj") || strings.Contains(d, "/isj.") ||
		strings.Contains(d, "10.1111/j.1365-2575") || strings.Contains(d, "10.1046/j.1365-2575"):
		return "Information Systems Journal"
	case strings.Contains(d, "10.1287/isre") || strings.Contains(d, "/isre."):
		return "Information Systems Research"
	case strings.Contains(d, "10.17705/1jais") || strings.Contains(d, "jais."):
		return "Journal of the Association for Information Systems"
	case strings.Contains(d, "10.1080/07421222") || strings.Contains(d, "0742-1222") ||
		strings.Contains(d, "10.2753/mis0742"):
		return "Journal of Management Information Systems"
	case strings.Contains(d, "10.25300/misq") || strings.Contains(d, "/misq/"):
		return "MIS Quarterly"
	case strings.Contains(d, "/j.jsis.") || strings.Contains(d, "0963-8687"):
		return "The Journal of Strategic Information Systems"
	case strings.Contains(d, "/j.infoandorg.") || strings.Contains(d, "1471-7727"):
		return "Information and Organization"
	case strings.Contains(d, "/j.im.") || strings.Contains(d, "0378-7206"):
		return "Information & Management"
	case strings.Contains(d, "/j.dss.") || strings.Contains(d, "/0167-9236") ||
		strings.Contains(d, "s0167-9236"):
		return "Decision Support Systems"
	default:
		return ""
	}
}

var doiYearPatterns = []*regexp.Regexp{
	regexp.MustCompile(`/j\.[a-z]+\.((?:19|20)\d{2})\.\d`),
	regexp.MustCompile(`(?i)0960085x\.((?:19|20)\d{2})\.`),
	regexp.MustCompile(`(?i)07421222\.((?:19|20)\d{2})\.`),
	regexp.MustCompile(`(?i)/misq/((?:19|20)\d{2})/`),
	regexp.MustCompile(`(?i)/isre\.((?:19|20)\d{2})\.`),
	regexp.MustCompile(`(?i)/(?:jit|ejis)\.((?:19|20)\d{2})\.`),
	regexp.MustCompile(`(?i)/s0167-9236\(((?:19|20)\d{2})\)`),
}

func inferYearFromDoi(doi string) *int {
	d := strings.ToLower(strings.TrimSpace(doi))
	max := time.Now().Year() + 1
	for _, re := range doiYearPatterns {
		if match := re.FindStringSubmatch(d); len(match) > 1 {
			year, _ := strconv.Atoi(match[1])
			if year >= 1990 && year <= max {
				return &year
			}
		}
	}
	return nil
}

// CoverageYear is one year inside a coverage breakdown bucket.
type CoverageYear struct {
	Year      int `json:"year"`
	Target    int `json:"target"`
	Collected int `json:"collected"`
	Missing   int `json:"missing"`
}

// CoverageJournal is one journal inside the DOI coverage breakdown.
type CoverageJournal struct {
	Name        string         `json:"name"`
	Target      int            `json:"target"`
	Collected   int            `json:"collected"`
	Missing     int            `json:"missing"`
	CoveragePct float64        `json:"coveragePct"`
	Years       []CoverageYear `json:"years"`
}

// DoiCoverageBreakdown is /api/stats/doi-coverage/breakdown.
type DoiCoverageBreakdown struct {
	Journals       []CoverageJournal `json:"journals"`
	Unattributed   *CoverageJournal  `json:"unattributed"`
	TargetTotal    int               `json:"targetTotal"`
	CollectedTotal int               `json:"collectedTotal"`
}

func coveragePct(collected, target int) float64 {
	if target == 0 {
		return 0
	}
	return math.Round(float64(collected)/float64(target)*1000) / 10
}

// GetDoiCoverageBreakdown ports getDoiCoverageBreakdown().
func (s *Store) GetDoiCoverageBreakdown(ctx context.Context) (*DoiCoverageBreakdown, error) {
	library, err := s.libraryDoiMeta(ctx)
	if err != nil {
		return nil, err
	}
	targets := targetDoiKeys(ctx)
	byJournal := map[string]*CoverageJournal{}
	yearMaps := map[string]map[int]*CoverageYear{}
	for _, name := range CurrentScope(ctx).Names() {
		byJournal[name] = &CoverageJournal{Name: name, Years: []CoverageYear{}}
		yearMaps[name] = map[int]*CoverageYear{}
	}
	unattributed := &CoverageJournal{Name: "未识别", Years: []CoverageYear{}}
	unattributedYears := map[int]*CoverageYear{}
	collectedTotal := 0
	bump := func(ymap map[int]*CoverageYear, year *int, field string) {
		if year == nil {
			return
		}
		row := ymap[*year]
		if row == nil {
			row = &CoverageYear{Year: *year}
			ymap[*year] = row
		}
		row.Target++
		switch field {
		case "collected":
			row.Collected++
		case "missing":
			row.Missing++
		}
	}

	for _, key := range targets {
		lib, collected := library[key]
		journal := ""
		var year *int
		if collected {
			collectedTotal++
			if lib.Journal != Unfiled {
				journal = lib.Journal
			}
			year = lib.Year
		}
		if journal == "" {
			journal = inferJournalFromDoi(key)
		}
		if _, ok := byJournal[journal]; !ok {
			journal = inferJournalFromDoi(key)
		}
		if year == nil {
			year = inferYearFromDoi(key)
		}
		bucket := unattributed
		ymap := unattributedYears
		if byJournal[journal] != nil {
			bucket = byJournal[journal]
			ymap = yearMaps[journal]
		}
		bucket.Target++
		if collected {
			bucket.Collected++
			bump(ymap, year, "collected")
		} else {
			bucket.Missing++
			bump(ymap, year, "missing")
		}
	}

	finalize := func(bucket *CoverageJournal, ymap map[int]*CoverageYear) *CoverageJournal {
		bucket.CoveragePct = coveragePct(bucket.Collected, bucket.Target)
		years := make([]int, 0, len(ymap))
		for year := range ymap {
			years = append(years, year)
		}
		sort.Ints(years)
		for _, year := range years {
			bucket.Years = append(bucket.Years, *ymap[year])
		}
		return bucket
	}

	out := &DoiCoverageBreakdown{TargetTotal: len(targets), CollectedTotal: collectedTotal}
	for _, name := range CurrentScope(ctx).Names() {
		out.Journals = append(out.Journals, *finalize(byJournal[name], yearMaps[name]))
	}
	finalize(unattributed, unattributedYears)
	if unattributed.Target > 0 {
		out.Unattributed = unattributed
	}
	return out, nil
}

// MissingDois is /api/stats/doi-coverage/missing.
type MissingDois struct {
	Total   int      `json:"total"`
	DOIs    []string `json:"dois"`
	Journal *string  `json:"journal"`
	Year    *int     `json:"year"`
}

// GetMissingTargetDois ports getMissingTargetDois().
func (s *Store) GetMissingTargetDois(ctx context.Context, journal string, yearRaw string) (*MissingDois, error) {
	library, err := s.libraryDoiMeta(ctx)
	if err != nil {
		return nil, err
	}
	var year *int
	if yearRaw != "" {
		if parsed, err := strconv.ParseFloat(yearRaw, 64); err == nil && !math.IsNaN(parsed) {
			y := int(parsed)
			year = &y
		}
	}
	out := &MissingDois{DOIs: []string{}}
	if journal != "" {
		out.Journal = &journal
	}
	out.Year = year
	for _, key := range targetDoiKeys(ctx) {
		if library[key].Journal != "" {
			continue
		}
		inferredJournal := inferJournalFromDoi(key)
		if journal != "" {
			if journal == "未识别" {
				if inferredJournal != "" {
					continue
				}
			} else if inferredJournal != journal {
				continue
			}
		}
		inferredYear := inferYearFromDoi(key)
		if year != nil {
			if inferredYear == nil || *inferredYear != *year {
				continue
			}
		}
		out.DOIs = append(out.DOIs, key)
	}
	sort.Strings(out.DOIs)
	out.Total = len(out.DOIs)
	return out, nil
}
