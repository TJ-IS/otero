package cli

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/sync/errgroup"
)

type batchOptions struct {
	apply, dryRun               bool
	limit, concurrency, delayMS int
	log                         string
}

func (o *batchOptions) flags(f *flag.FlagSet, workers int) {
	f.BoolVar(&o.apply, "apply", false, "write changes")
	f.BoolVar(&o.dryRun, "dry-run", false, "preview only (default)")
	f.IntVar(&o.limit, "limit", 0, "maximum records (0 = all)")
	f.IntVar(&o.concurrency, "concurrency", workers, "parallel workers")
	f.StringVar(&o.log, "log", "", "audit path (.csv or .jsonl)")
}

func (o *batchOptions) parse(f *flag.FlagSet, args []string) error {
	if err := f.Parse(args); err != nil {
		return err
	}
	if f.NArg() != 0 || o.concurrency < 1 || o.delayMS < 0 || o.limit < 0 || o.apply && o.dryRun {
		return fmt.Errorf("invalid arguments for %s", f.Name())
	}
	return nil
}

func runJobs(ctx context.Context, keys []string, concurrency int, delay time.Duration, fn func(string) error) error {
	var failed atomic.Int64
	var group errgroup.Group
	group.SetLimit(min(concurrency, max(1, len(keys))))
	for i, key := range keys {
		if delay > 0 && i > 0 && i%concurrency == 0 {
			if err := group.Wait(); err != nil {
				return err
			}
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(delay):
			}
		}
		if ctx.Err() != nil {
			break
		}
		group.Go(func() error {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if err := fn(key); err != nil {
				failed.Add(1)
				fmt.Fprintf(os.Stderr, "%s: %v\n", key, err)
			}
			return nil
		})
	}
	if err := group.Wait(); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if n := failed.Load(); n > 0 {
		return fmt.Errorf("%d of %d operations failed", n, len(keys))
	}
	fmt.Fprintf(os.Stderr, "Processed %d records\n", len(keys))
	return nil
}

type auditRow struct {
	At     time.Time `json:"at"`
	Apply  bool      `json:"apply"`
	Key    string    `json:"key"`
	Action string    `json:"action"`
	Result any       `json:"result,omitempty"`
	Error  string    `json:"error,omitempty"`
}

func (o batchOptions) run(ctx context.Context, name string, keys []string, process func(string) (any, error)) error {
	if o.log == "" {
		ext := ".jsonl"
		if name == "extract" || name == "enrich" || name == "repair-doi" {
			ext = ".csv"
		}
		o.log = filepath.Join("data", name+"-"+time.Now().UTC().Format("20060102-150405.000000000")+ext)
	}
	if err := os.MkdirAll(filepath.Dir(o.log), 0755); err != nil {
		return err
	}
	file, err := os.OpenFile(o.log, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "apply=%t report=%s\n", o.apply, o.log)
	var mu sync.Mutex

	var table *csv.Writer
	if strings.HasSuffix(o.log, ".csv") {
		table = csv.NewWriter(file)
		info, err := file.Stat()
		if err != nil {
			file.Close()
			return err
		}
		if info.Size() == 0 {
			if err = table.Write([]string{"at", "apply", "key", "action", "result", "error"}); err != nil {
				file.Close()
				return err
			}
		}
	}
	err = runJobs(ctx, keys, o.concurrency, time.Duration(o.delayMS)*time.Millisecond, func(key string) error {
		value, err := process(key)
		row := auditRow{At: time.Now().UTC(), Apply: o.apply, Key: key, Action: name, Result: value}
		if err != nil {
			row.Error = err.Error()
		}
		mu.Lock()
		defer mu.Unlock()
		if table == nil {
			return errors.Join(err, json.NewEncoder(file).Encode(row))
		}
		result, encodeErr := json.Marshal(value)
		writeErr := table.Write([]string{row.At.Format(time.RFC3339Nano), fmt.Sprint(row.Apply), key, name, string(result), row.Error})
		table.Flush()
		return errors.Join(err, encodeErr, writeErr, table.Error())
	})
	if table != nil {
		table.Flush()
		err = errors.Join(err, table.Error())
	}
	return errors.Join(err, file.Close())
}
