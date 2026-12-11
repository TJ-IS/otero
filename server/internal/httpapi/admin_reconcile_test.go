package httpapi

import (
	"context"
	"sync/atomic"
	"testing"
	"time"
)

func TestAdminReconcileCachesAndCoalescesInFlightScans(t *testing.T) {
	server := &Server{storageAdmin: AdminStorageConfig{Type: "s3", Bucket: "test-bucket"}}
	started := make(chan struct{})
	release := make(chan struct{})
	var calls atomic.Int32
	server.adminReconcileRunner = func(context.Context) (any, error) {
		if calls.Add(1) == 1 {
			close(started)
		}
		<-release
		return adminReconcileResult{
			Status: "ok", StorageType: "s3", Bucket: "test-bucket",
			Summary: adminReconcileSummary{R2Objects: 3},
		}, nil
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	type outcome struct {
		result any
		err    error
	}
	first := make(chan outcome, 1)
	second := make(chan outcome, 1)
	go func() {
		result, err := server.adminReconcile(ctx, true)
		first <- outcome{result, err}
	}()
	<-started
	go func() {
		result, err := server.adminReconcile(ctx, true)
		second <- outcome{result, err}
	}()
	select {
	case <-second:
		t.Fatal("second reconciliation finished before the in-flight scan")
	case <-time.After(25 * time.Millisecond):
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("concurrent scans = %d, want 1", got)
	}

	close(release)
	for index, channel := range []chan outcome{first, second} {
		select {
		case got := <-channel:
			if got.err != nil {
				t.Fatal(got.err)
			}
			result, ok := got.result.(adminReconcileResult)
			if !ok || result.Status != "ok" || result.Cached {
				t.Fatalf("result %d = %#v", index+1, got.result)
			}
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
	}

	cached, err := server.adminReconcile(ctx, false)
	if err != nil {
		t.Fatal(err)
	}
	if result, ok := cached.(adminReconcileResult); !ok || !result.Cached {
		t.Fatalf("cached result = %#v", cached)
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("cache miss triggered another scan: %d", got)
	}

	forced, err := server.adminReconcile(ctx, true)
	if err != nil {
		t.Fatal(err)
	}
	if result, ok := forced.(adminReconcileResult); !ok || result.Cached {
		t.Fatalf("forced result = %#v", forced)
	}
	if got := calls.Load(); got != 2 {
		t.Fatalf("forced scan count = %d, want 2", got)
	}
}
