package main

import (
	"archive/zip"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

//go:embed previous.json
var previousJSON []byte

/** The builder embeds the expected index digest in the executable before appending the ZIP. */
var digest string
var damaged = errors.New("damaged")

const receiptName = ".tenon-install.json"

type entry struct {
	Path   string `json:"path"`
	Bytes  int64  `json:"bytes"`
	Mode   int    `json:"mode"`
	Group  string `json:"group"`
	SHA256 string `json:"sha256"`
}

type index struct {
	Schema   int                    `json:"schema"`
	Platform string                 `json:"platform"`
	Version  string                 `json:"version"`
	Compiler string                 `json:"compiler"`
	Files    []entry                `json:"files"`
	Runtime  map[string]requirement `json:"runtime,omitempty"`
	Omitted  []omittedEntry         `json:"omitted,omitempty"`
}

type archive struct {
	index
	zip      *zip.ReadCloser
	content  map[string]*zip.File
	packed   map[string][]*zip.File
	previous map[string]string
	release  string
	sizes    map[string]int64
}

func checksum(b []byte) string {
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}

func bundle() (*archive, error) {
	file, err := os.Executable()
	if err != nil {
		return nil, err
	}
	return inspect(file, digest)
}

/** Read the archive from the running program and reject unexpected files before any writes. */
func inspect(file, expected string) (*archive, error) {
	z, err := zip.OpenReader(file)
	if err != nil {
		return nil, damaged
	}
	a := &archive{zip: z, content: make(map[string]*zip.File), sizes: map[string]int64{
		"editor": 0, "engine": 0, "bid": 0, "games": 0,
	}}
	if err = a.check(expected); err != nil || json.Unmarshal(previousJSON, &a.previous) != nil {
		z.Close()
		return nil, damaged
	}
	a.release = expected[:12]
	return a, nil
}

func (a *archive) check(expected string) error {
	if len(a.zip.File) > 50001 {
		return damaged
	}
	for _, f := range a.zip.File {
		if !f.Mode().IsRegular() || f.UncompressedSize64 > 1<<30 || a.content[f.Name] != nil {
			return damaged
		}
		a.content[f.Name] = f
	}
	info := a.content["release.json"]
	if info == nil || info.UncompressedSize64 > 16<<20 {
		return damaged
	}
	r, err := info.Open()
	if err != nil {
		return damaged
	}
	defer r.Close()
	raw, err := io.ReadAll(io.LimitReader(r, 16<<20+1))
	var layout distribution
	if err != nil || checksum(raw) != expected || json.Unmarshal(raw, &layout) != nil {
		return damaged
	}
	a.index = layout.index
	if a.Schema != 1 || a.Platform != runtime.GOOS || len(a.Files) > 50000 || len(a.Omitted) != 0 {
		return damaged
	}
	used := map[string]bool{"release.json": true, receiptName: true}
	for _, e := range a.Files {
		folded := strings.ToLower(e.Path)
		path, err := filepath.Localize(e.Path)
		if err != nil || path == "." || strings.ContainsAny(e.Path, "\\:\x00") || used[folded] {
			return damaged
		}
		_, known := a.sizes[e.Group]
		if !known || e.Bytes < 0 || len(e.SHA256) != 64 ||
			e.Mode != 0644 && e.Mode != 0755 {
			return damaged
		}
		used[folded] = true
		a.sizes[e.Group] += e.Bytes
	}
	for _, n := range a.sizes {
		if n == 0 {
			return damaged
		}
	}
	return a.bindBlocks(layout.GameBlocks)
}
