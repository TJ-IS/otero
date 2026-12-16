// Package merkle implements the deterministic DOI Merkle tree exposed by the
// workbench.
package merkle

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"sort"
	"strings"
	"sync"
)

// Sibling is one proof step.
type Sibling struct {
	Hash string `json:"hash"`
	Side string `json:"side"`
}

// PathStep is the human-readable proof derivation.
type PathStep struct {
	Step        int    `json:"step"`
	InputHash   string `json:"inputHash"`
	SiblingHash string `json:"siblingHash"`
	SiblingSide string `json:"siblingSide"`
	Combined    string `json:"combined"`
	OutputHash  string `json:"outputHash"`
}

// Proof is the membership proof returned by /merkle/exists.
type Proof struct {
	DOI      string     `json:"doi"`
	LeafHash string     `json:"leafHash"`
	Root     string     `json:"root"`
	Siblings []Sibling  `json:"siblings"`
	Path     []PathStep `json:"path"`
}

// Tree is a lazily-built in-memory tree.
type Tree struct {
	mu       sync.Mutex
	built    bool
	root     *string
	levels   [][]string
	doiIndex map[string]int
}

// New returns an empty tree.
func New() *Tree { return &Tree{} }

// Normalize mirrors normalizeDoi().
func Normalize(doi string) string {
	return strings.ToLower(strings.TrimSpace(doi))
}

// Hash returns the lowercase hex SHA-256 of the input.
func Hash(input string) string {
	sum := sha256.Sum256([]byte(input))
	return hex.EncodeToString(sum[:])
}

func build(dois []string) ([][]string, *string, map[string]int) {
	uniqueSet := map[string]bool{}
	for _, doi := range dois {
		uniqueSet[Normalize(doi)] = true
	}
	unique := make([]string, 0, len(uniqueSet))
	for doi := range uniqueSet {
		if doi != "" {
			unique = append(unique, doi)
		}
	}
	sort.Strings(unique)
	if len(unique) == 0 {
		return nil, nil, map[string]int{}
	}
	index := make(map[string]int, len(unique))
	level := make([]string, len(unique))
	for i, doi := range unique {
		index[doi] = i
		level[i] = Hash(doi)
	}
	levels := [][]string{level}
	for len(level) > 1 {
		next := make([]string, 0, (len(level)+1)/2)
		for i := 0; i < len(level); i += 2 {
			right := level[i]
			if i+1 < len(level) {
				right = level[i+1]
			}
			next = append(next, Hash(level[i]+right))
		}
		levels = append(levels, next)
		level = next
	}
	root := level[0]
	return levels, &root, index
}

func (t *Tree) ensure(ctx context.Context, load func(context.Context) ([]string, error)) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.ensureLocked(ctx, load)
}

func (t *Tree) ensureLocked(ctx context.Context, load func(context.Context) ([]string, error)) error {
	if t.built {
		return nil
	}
	dois, err := load(ctx)
	if err != nil {
		return err
	}
	t.levels, t.root, t.doiIndex = build(dois)
	t.built = true
	return nil
}

// Rebuild refreshes the tree from the database.
func (t *Tree) Rebuild(ctx context.Context, load func(context.Context) ([]string, error)) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.built = false
	t.levels = nil
	t.root = nil
	t.doiIndex = nil
	return t.ensureLocked(ctx, load)
}

// Root returns the current root, or nil for an empty tree.
func (t *Tree) Root(ctx context.Context, load func(context.Context) ([]string, error)) (*string, error) {
	if err := t.ensure(ctx, load); err != nil {
		return nil, err
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.root == nil {
		return nil, nil
	}
	root := *t.root
	return &root, nil
}

// LeafCount returns the number of unique DOIs.
func (t *Tree) LeafCount(ctx context.Context, load func(context.Context) ([]string, error)) (int, error) {
	if err := t.ensure(ctx, load); err != nil {
		return 0, err
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	return len(t.doiIndex), nil
}

// Snapshot returns all values under one lock, even during a concurrent rebuild.
func (t *Tree) Snapshot(ctx context.Context, doi string, load func(context.Context) ([]string, error)) (*string, int, *Proof, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if err := t.ensureLocked(ctx, load); err != nil {
		return nil, 0, nil, err
	}
	return t.root, len(t.doiIndex), t.proofLocked(doi), nil
}

func (t *Tree) Proof(ctx context.Context, doi string, load func(context.Context) ([]string, error)) (*Proof, error) {
	_, _, proof, err := t.Snapshot(ctx, doi, load)
	return proof, err
}
func (t *Tree) proofLocked(doi string) *Proof {
	if len(t.levels) == 0 {
		return nil
	}
	normalized := Normalize(doi)
	index, ok := t.doiIndex[normalized]
	if !ok {
		return nil
	}
	siblings := []Sibling{}
	path := []PathStep{}
	current := Hash(normalized)
	for level := 0; level < len(t.levels)-1; level++ {
		isRight := index%2 == 1
		siblingIndex := index + 1
		side := "right"
		if isRight {
			siblingIndex = index - 1
			side = "left"
		}
		siblingHash := current
		if siblingIndex >= 0 && siblingIndex < len(t.levels[level]) {
			siblingHash = t.levels[level][siblingIndex]
		}
		siblings = append(siblings, Sibling{Hash: siblingHash, Side: side})
		combined := current + siblingHash
		if side == "left" {
			combined = siblingHash + current
		}
		output := Hash(combined)
		path = append(path, PathStep{
			Step: level, InputHash: current, SiblingHash: siblingHash,
			SiblingSide: side, Combined: combined, OutputHash: output,
		})
		current = output
		index /= 2
	}
	return &Proof{
		DOI: normalized, LeafHash: Hash(normalized), Root: *t.root,
		Siblings: siblings, Path: path,
	}
}

// Verify checks a proof's siblings against its claimed root.
func Verify(doi string, proof Proof) bool {
	hash := Hash(Normalize(doi))
	for _, sibling := range proof.Siblings {
		if sibling.Side == "left" {
			hash = Hash(sibling.Hash + hash)
		} else {
			hash = Hash(hash + sibling.Hash)
		}
	}
	return hash == proof.Root
}
