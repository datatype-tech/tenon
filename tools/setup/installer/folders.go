package main

import (
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
)

/** No files or file contents are exposed through the local picker. */
type directory struct {
	Path        string   `json:"path"`
	Parent      string   `json:"parent"`
	Destination string   `json:"destination"`
	Places      []string `json:"places"`
	Entries     []string `json:"entries"`
	Truncated   bool     `json:"truncated"`
}

/** List available child directories at the requested path or an existing parent. */
func picker(request string, hidden bool, filter string) (directory, error) {
	path := filepath.Clean(request)
	requested := path
	filter = strings.ToLower(strings.TrimSpace(filter))
	if !filepath.IsAbs(path) || runtime.GOOS == "windows" && len(filepath.VolumeName(path)) != 2 {
		return directory{}, badPath
	}
	for {
		info, err := os.Lstat(path)
		if err == nil && info.IsDir() {
			break
		}
		if !os.IsNotExist(err) || path == filepath.Dir(path) {
			return directory{}, badPath
		}
		path = filepath.Dir(path)
	}
	dir, err := os.Open(path)
	if err != nil {
		return directory{}, badPath
	}
	defer dir.Close()
	r := directory{Path: path, Parent: filepath.Dir(path), Places: places(), Entries: []string{}}
	r.Destination = filepath.Join(path, "Tenon")
	/** Suggest a custom receipt directory without accepting its contents as an installation. */
	info, stat := os.Lstat(filepath.Join(path, receiptName))
	switch {
	case requested != path:
		if _, err := destination(request); err != nil {
			return directory{}, err
		}
		r.Destination = requested
	case strings.EqualFold(filepath.Base(path), "Tenon"), stat == nil && info.Mode().IsRegular():
		r.Destination = path
	}
	for {
		list, err := dir.ReadDir(256)
		if err == io.EOF {
			break
		}
		if err != nil {
			return directory{}, badPath
		}
		for _, entry := range list {
			name := entry.Name()
			if !entry.IsDir() || entry.Type()&os.ModeSymlink != 0 || (!hidden && strings.HasPrefix(name, ".")) {
				continue
			}
			if filter != "" && !strings.Contains(strings.ToLower(name), filter) {
				continue
			}
			r.Entries = append(r.Entries, name)
		}
		if len(r.Entries) > 2000 {
			r.Truncated = true
			break
		}
	}
	slices.SortFunc(r.Entries, func(a, b string) int { return strings.Compare(strings.ToLower(a), strings.ToLower(b)) })
	return r, nil
}
