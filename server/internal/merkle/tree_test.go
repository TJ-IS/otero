package merkle

import (
	"context"
	"testing"
)

func TestMembership(t *testing.T) {
	tree := New()
	load := func(context.Context) ([]string, error) {
		return []string{"10.1/B", "10.1/a", " 10.1/b ", "10.1/c", ""}, nil
	}
	for _, doi := range []string{"10.1/a", "10.1/b", "10.1/c"} {
		root, n, proof, err := tree.Snapshot(t.Context(), doi, load)
		if err != nil || root == nil || n != 3 || proof == nil || proof.Root != *root || !Verify(doi, *proof) {
			t.Fatalf("snapshot for %s: %+v %v", doi, proof, err)
		}
	}
	if proof, err := tree.Proof(t.Context(), "10.1/d", load); err != nil || proof != nil {
		t.Fatalf("unknown member: %+v %v", proof, err)
	}
}
