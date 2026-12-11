package storage

import (
	"errors"
	"io"
	"io/fs"
	"os"
)

// openFile opens a local file, translating a missing path into ErrNotFound.
func openFile(root *os.Root, name string) (io.ReadCloser, int64, error) {
	f, err := root.Open(name)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, 0, ErrNotFound
		}
		return nil, 0, err
	}
	st, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, 0, err
	}
	if !st.Mode().IsRegular() {
		_ = f.Close()
		return nil, 0, ErrNotFound
	}
	return f, st.Size(), nil
}
