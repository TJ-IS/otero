package storage

import (
	"context"
	"errors"
	"fmt"
	"io"

	"github.com/minio/minio-go/v7"
)

// ReadBytes uses one GET without a preceding HEAD. A positive length selects
// a member of an immutable archive, zero reads a complete object.
func ReadBytes(ctx context.Context, objects Store, name string, offset, length, limit int64) ([]byte, error) {
	if !validObjectName(name) || offset < 0 || length < 0 || length > limit || offset+length < offset {
		return nil, errors.New("invalid storage range")
	}
	var reader io.ReadCloser
	var err error
	if remote, ok := objects.(*s3Store); ok {
		var opts minio.GetObjectOptions
		if length > 0 {
			if err := opts.SetRange(offset, offset+length-1); err != nil {
				return nil, err
			}
		}
		core := minio.Core{Client: remote.client}
		reader, _, _, err = core.GetObject(ctx, remote.bucket, name, opts)
		if err != nil {
			return nil, mapS3Error(err)
		}
	} else {
		reader, _, err = objects.Open(ctx, name)
		if err != nil {
			return nil, err
		}
		if offset > 0 {
			if seeker, ok := reader.(io.Seeker); ok {
				_, err = seeker.Seek(offset, io.SeekStart)
			} else {
				_, err = io.CopyN(io.Discard, reader, offset)
			}
			if err != nil {
				reader.Close()
				return nil, err
			}
		}
	}
	defer reader.Close()
	readLimit := limit + 1
	if length > 0 {
		readLimit = length
	}
	data, err := io.ReadAll(io.LimitReader(reader, readLimit))
	if err != nil {
		return nil, err
	}
	if length > 0 && int64(len(data)) != length {
		return nil, io.ErrUnexpectedEOF
	}
	if length == 0 && int64(len(data)) > limit {
		return nil, fmt.Errorf("object larger than %d bytes", limit)
	}
	return data, nil
}
