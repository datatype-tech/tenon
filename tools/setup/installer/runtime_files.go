package main

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

/** Only names, feature labels and digests go to the browser. Keep the selected directory
 * and file identities private to the launcher and its explicitly configured children.
 */
type runtimeFile struct {
	Name    string `json:"name"`
	Feature string `json:"feature"`
	Hash    string `json:"hash"`
	info    os.FileInfo
}

type localRuntime struct {
	dir   string
	files []runtimeFile
}

/** Recognize x64 SDK release names, including unversioned Linux symlinks.
 * A matching filename does not establish trust or device capability.
 */
func runtimeFeature(name, platform string) string {
	for _, code := range []string{"dlss", "dlssd", "dlssg"} {
		switch platform {
		case "windows":
			if strings.EqualFold(name, "nvngx_"+code+".dll") {
				return code
			}
		case "linux":
			suffix, ok := strings.CutPrefix(name, "libnvidia-ngx-"+code+".so")
			if !ok {
				continue
			}
			for suffix != "" {
				digits, dot := strings.CutPrefix(suffix, ".")
				suffix = strings.TrimLeft(digits, "0123456789")
				if !dot || len(suffix) == len(digits) {
					return ""
				}
			}
			return code
		}
	}
	return ""
}

func sameLibrary(a, b os.FileInfo) bool {
	return os.SameFile(a, b) && a.Size() == b.Size() && a.ModTime().Equal(b.ModTime())
}

/** Read only ordinary libraries inside the chosen directory, without loading code. */
func fileDigest(root *os.Root, library runtimeFile) (string, bool) {
	f, err := root.Open(library.Name)
	if err != nil {
		return "", false
	}
	defer f.Close()
	before, err := f.Stat()
	if err != nil || !sameLibrary(library.info, before) || !adapterHeader(f, runtime.GOOS) {
		return "", false
	}
	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil || n != before.Size() {
		return "", false
	}
	after, err := f.Stat()
	if err != nil || !sameLibrary(before, after) {
		return "", false
	}
	return hex.EncodeToString(h.Sum(nil)), true
}

/** Read directory entries in batches. A versioned .so and its alias share a digest.
 * Status polling only checks the file set and identities. Launches also rehash the contents.
 */
func runtimeContents(dir string, deep bool) ([]runtimeFile, bool) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, false
	}
	defer root.Close()
	f, err := root.Open(".")
	if err != nil {
		return nil, false
	}
	defer f.Close()
	var files []runtimeFile
	buffer := make(map[int64][]runtimeFile)
	for {
		names, readErr := f.Readdirnames(128)
		for _, name := range names {
			code := runtimeFeature(name, runtime.GOOS)
			if code == "" {
				continue
			}
			info, err := root.Stat(name)
			if err != nil || !info.Mode().IsRegular() {
				return nil, false
			}
			lib := runtimeFile{Name: name, Feature: code, info: info}
			if deep {
				for _, other := range buffer[info.Size()] {
					if sameLibrary(info, other.info) {
						lib.Hash = other.Hash
						break
					}
				}
				if lib.Hash == "" {
					var ok bool
					lib.Hash, ok = fileDigest(root, lib)
					if !ok {
						return nil, false
					}
					buffer[info.Size()] = append(buffer[info.Size()], lib)
				}
			}
			files = append(files, lib)
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return nil, false
		}
	}
	slices.SortFunc(files, func(a, b runtimeFile) int { return strings.Compare(a.Name, b.Name) })
	return files, len(files) > 0
}

/** Selecting a feature file grants NGX a search directory, never an adapter override. */
func identifyRuntime(path string) (*localRuntime, bool) {
	dir, name := filepath.Dir(path), filepath.Base(path)
	if !validModulePath(path) || !utf8.ValidString(path) || strings.ContainsAny(path, "\r\n\x00") ||
		runtimeFeature(name, runtime.GOOS) == "" || runtime.GOOS == "windows" && len(utf16.Encode([]rune(dir))) >= 4096 {
		return nil, false
	}
	files, ok := runtimeContents(dir, true)
	if ok {
		for _, file := range files {
			if file.Name == name || runtime.GOOS == "windows" && strings.EqualFold(file.Name, name) {
				return &localRuntime{dir, files}, true
			}
		}
	}
	return nil, false
}

func (r *localRuntime) unchanged(deep bool) bool {
	if r == nil {
		return true
	}
	files, ok := runtimeContents(r.dir, deep)
	return ok && slices.EqualFunc(files, r.files, func(a, b runtimeFile) bool {
		return a.Name == b.Name && sameLibrary(a.info, b.info) && (!deep || a.Hash == b.Hash)
	})
}
