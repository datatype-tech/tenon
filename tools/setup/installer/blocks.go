package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"hash"
	"io"
	"strings"
)

const blockPrefix = "game-blocks/"

/** Only the distribution carries block references. Installed receipts retain the logical file
 * paths, lengths, modes and hashes so a new kit can repair or upgrade an older flat install.
 */
type distribution struct {
	index
	GameBlocks map[string][]string `json:"gameBlocks,omitempty"`
}

/** Bind every physical member exactly once or to one or more validated block references.
 * Block names are opaque content digests and are never interpreted as filesystem paths.
 */
func (a *archive) bindBlocks(table map[string][]string) error {
	a.packed = make(map[string][]*zip.File, len(table))
	used := make(map[string]bool)
	count := 0
	for _, e := range a.Files {
		if strings.HasPrefix(strings.ToLower(e.Path), blockPrefix) {
			return damaged
		}
		keys, ok := table[e.Path]
		if !ok {
			f := a.content[e.Path]
			if f == nil || int64(f.UncompressedSize64) != e.Bytes {
				return damaged
			}
			continue
		}
		count += len(keys)
		name := strings.Split(e.Path, "/")
		if count > 100000 || len(keys) == 0 || len(name) != 3 || e.Group != "games" ||
			name[0] != "Games" || name[2] != "game" && name[2] != "game.exe" ||
			a.content[e.Path] != nil || e.Bytes < 1 || e.Bytes > 1<<30 {
			return damaged
		}
		var total int64
		for _, key := range keys {
			if len(key) != 64 || strings.ToLower(key) != key {
				return damaged
			}
			if _, err := hex.DecodeString(key); err != nil {
				return damaged
			}
			part := a.content[blockPrefix+key]
			if part == nil || part.UncompressedSize64 == 0 || part.UncompressedSize64 > 128<<10 {
				return damaged
			}
			total += int64(part.UncompressedSize64)
			if total > e.Bytes {
				return damaged
			}
			a.packed[e.Path] = append(a.packed[e.Path], part)
			used[key] = true
		}
		if total != e.Bytes {
			return damaged
		}
	}
	if len(table) != len(a.packed) || len(a.content) != len(a.Files)-len(table)+len(used)+1 {
		return damaged
	}
	return nil
}

func (a *archive) openEntry(name string) (io.ReadCloser, error) {
	if parts, ok := a.packed[name]; ok {
		return &blockReader{parts: parts, digest: sha256.New()}, nil
	}
	if f := a.content[name]; f != nil {
		return f.Open()
	}
	return nil, damaged
}

/** Decompress just one block at a time, including during repair and component upgrades.
 * The outer extraction loop checks the hash and exact length of the reconstructed program.
 */
type blockReader struct {
	parts  []*zip.File
	active io.ReadCloser
	digest hash.Hash
}

func (b *blockReader) Close() error {
	if b.active == nil {
		return nil
	}
	err := b.active.Close()
	b.active = nil
	return err
}

func (b *blockReader) Read(p []byte) (int, error) {
	for len(b.parts) > 0 {
		part := b.parts[0]
		if b.active == nil {
			reader, err := part.Open()
			if err != nil {
				return 0, damaged
			}
			b.active = reader
			b.digest.Reset()
		}
		n, err := b.active.Read(p)
		b.digest.Write(p[:n])
		if err != io.EOF {
			return n, err
		}
		if b.Close() != nil || blockPrefix+hex.EncodeToString(b.digest.Sum(nil)) != part.Name {
			return 0, damaged
		}
		b.parts = b.parts[1:]
		if n > 0 {
			return n, nil
		}
	}
	return 0, io.EOF
}
