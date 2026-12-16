package storage

import (
	"container/list"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	"golang.org/x/sync/singleflight"
)

// Cache is disposable. Only the origin can write objects or mark them deleted.
type Cache struct {
	dir                   string
	budget, reserve, used int64
	mu                    sync.Mutex
	order                 list.List
	entries               map[string]*list.Element
	loads                 singleflight.Group
}

type cacheFile struct {
	name string
	size int64
	last time.Time
}

func NewCache(dir string, budget, reserve int64) (*Cache, error) {
	if budget <= 0 || dir == "" {
		return nil, nil
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	c := &Cache{dir: dir, budget: budget, reserve: reserve, entries: make(map[string]*list.Element)}
	var files []cacheFile
	for _, entry := range entries {
		name := entry.Name()
		if !entry.Type().IsRegular() {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		if strings.HasPrefix(name, ".fill-") && time.Since(info.ModTime()) > time.Hour {
			_ = os.Remove(filepath.Join(dir, name))
			continue
		}
		if len(name) != sha256.Size*2 {
			continue
		}
		if _, err := hex.DecodeString(name); err != nil {
			continue
		}
		files = append(files, cacheFile{name, info.Size(), info.ModTime()})
	}
	sort.Slice(files, func(i, j int) bool { return files[i].last.Before(files[j].last) })
	for _, file := range files {
		c.add(file)
	}
	c.makeRoom(0)
	return c, nil
}

func (c *Cache) add(f cacheFile) {
	c.entries[f.name] = c.order.PushBack(f)
	c.used += f.size
}

func (c *Cache) forget(e *list.Element) {
	file := e.Value.(cacheFile)
	c.order.Remove(e)
	delete(c.entries, file.name)
	c.used -= file.size
}

func (c *Cache) makeRoom(size int64) bool {
	if size > c.budget {
		return false
	}
	var stat syscall.Statfs_t
	if syscall.Statfs(c.dir, &stat) != nil {
		return false
	}
	available := int64(stat.Bavail) * int64(stat.Bsize)
	for c.used+size > c.budget || available-size < c.reserve {
		e := c.order.Front()
		if e == nil {
			return false
		}
		file := e.Value.(cacheFile)
		err := os.Remove(filepath.Join(c.dir, file.name))
		if err != nil && !os.IsNotExist(err) {
			return false
		}
		c.forget(e)
		if err == nil {
			available += file.size
		}
	}
	return true
}

func (c *Cache) hit(name string) (*os.File, int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e := c.entries[name]
	if e == nil {
		return nil, 0
	}
	file := e.Value.(cacheFile)
	f, err := os.Open(filepath.Join(c.dir, name))
	if err != nil {
		c.forget(e)
		return nil, 0
	}
	info, err := f.Stat()
	if err != nil || info.Size() != file.size {
		f.Close()
		c.forget(e)
		return nil, 0
	}
	c.order.MoveToBack(e)
	if time.Since(file.last) > time.Minute {
		file.last = time.Now()
		e.Value = file
		_ = os.Chtimes(f.Name(), file.last, file.last)
	}
	return f, file.size
}

type Loader func(context.Context) (io.ReadCloser, int64, error)

var errCacheMiss = errors.New("cache unavailable")

// Open coalesces only the fill. Each waiter gets an independent seekable file
// descriptor, including clients making concurrent PDF range requests.
func (c *Cache) Open(ctx context.Context, key string, load Loader) (io.ReadCloser, int64, error) {
	if c == nil || key == "" {
		return load(ctx)
	}
	name := objectDigest(key)
	if f, size := c.hit(name); f != nil {
		return f, size, nil
	}
	result := c.loads.DoChan(name, func() (any, error) {
		if f, _ := c.hit(name); f != nil {
			f.Close()
			return nil, nil
		}
		fillCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 60*time.Second)
		defer cancel()
		reader, size, err := load(fillCtx)
		if err != nil {
			return nil, err
		}
		defer reader.Close()
		c.mu.Lock()
		ok := size > 0 && c.makeRoom(size)
		if ok {
			c.used += size
		}
		c.mu.Unlock()
		if !ok {
			return nil, errCacheMiss
		}
		defer func() { c.mu.Lock(); c.used -= size; c.mu.Unlock() }()
		file, err := os.CreateTemp(c.dir, ".fill-")
		if err != nil {
			return nil, errCacheMiss
		}
		defer os.Remove(file.Name())
		n, copyErr := io.Copy(file, io.LimitReader(reader, size+1))
		if err := file.Close(); err != nil || copyErr != nil || n != size {
			return nil, errCacheMiss
		}
		c.mu.Lock()
		defer c.mu.Unlock()
		if err := os.Rename(file.Name(), filepath.Join(c.dir, name)); err != nil {
			return nil, errCacheMiss
		}
		c.add(cacheFile{name, size, time.Now()})
		return nil, nil
	})
	select {
	case <-ctx.Done():
		return nil, 0, ctx.Err()
	case res := <-result:
		if res.Err != nil && !errors.Is(res.Err, errCacheMiss) {
			return nil, 0, res.Err
		}
		if f, size := c.hit(name); f != nil {
			return f, size, nil
		}
		return load(ctx)
	}
}
