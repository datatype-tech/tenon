package main

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
)

/** Keep free space for the receipt, directory blocks and filesystem allocation rounding. */
const diskReserve int64 = 16 << 20

var (
	badPath    = errors.New("path")
	busyPath   = errors.New("occupied")
	noSpace    = errors.New("space")
	badChoice  = errors.New("options")
	stopped    = errors.New("cancelled")
	badProfile = errors.New("profileError")
)

type quote struct {
	Path     string          `json:"path"`
	Size     int64           `json:"size"`
	Free     int64           `json:"free"`
	Required int64           `json:"required,omitempty"`
	Selected map[string]bool `json:"selected"`
	Upgrade  *upgradeSummary `json:"upgrade,omitempty"`
	Verify   bool            `json:"verify,omitempty"`
	Error    string          `json:"error,omitempty"`
}

/** Compare bytes before formatting. At exact capacity the operation can proceed. */
func (q quote) checkSpace() error {
	if q.Free < q.Required {
		return noSpace
	}
	return nil
}

func problem(err error) string {
	if err == nil {
		return ""
	}
	for _, kind := range []error{badPath, busyPath, noSpace, badChoice, componentConflict, damaged, stopped, otherBuild, invalidFiles, modifiedBuild, changed, restoreFailed, inflight, sdkFailed, badProfile} {
		if errors.Is(err, kind) || err.Error() == kind.Error() {
			return kind.Error()
		}
	}
	return "write"
}

/** Resolve only the destination volume and status. Typing a path must never write to disk. */
func (o options) estimate(m machine) quote {
	q := quote{Path: filepath.Clean(o.Path), Selected: o.selectGroups(m)}
	for k, active := range q.Selected {
		if active {
			q.Size += m.Sizes[k]
		}
	}
	if err := o.pickTitles(&q, m); err != nil {
		q.Error = problem(err)
		return q
	}
	q.Required = q.Size + diskReserve
	if o.Bid != "auto" && o.Bid != "install" && o.Bid != "skip" ||
		o.Language != "en" && o.Language != "zh" ||
		(!o.Engine || m.BidDisabled) && q.Selected["bid"] || o.Engine && !m.Available {
		q.Error = "options"
		return q
	}
	path, err := destination(o.Path)
	if err == nil {
		q.Free, err = capacity(path)
	}
	if err == nil {
		err = q.checkSpace()
	}
	q.Error = problem(err)
	return q
}

func destination(path string) (string, error) {
	if !filepath.IsAbs(path) || strings.TrimSpace(path) != path || strings.ContainsAny(path, "\r\n\x00") {
		return "", badPath
	}
	if runtime.GOOS == "windows" && (len(filepath.VolumeName(path)) != 2 ||
		strings.ContainsAny(path[2:], `:*?"<>|`)) {
		return "", badPath
	}
	target := filepath.Clean(path)
	if target == filepath.Dir(target) {
		return "", badPath
	}
	for _, part := range strings.Split(filepath.ToSlash(path), "/") {
		if part == ".." || part == "." || len(part) > 255 {
			return "", badPath
		}
		if runtime.GOOS == "windows" && (strings.HasSuffix(part, ".") || strings.HasSuffix(part, " ")) {
			return "", badPath
		}
	}
	for here := target; ; here = filepath.Dir(here) {
		info, err := os.Lstat(here)
		if os.IsNotExist(err) && here != filepath.Dir(here) {
			continue
		}
		if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			return "", badPath
		}
		if here == target {
			dir, err := os.Open(here)
			if err != nil {
				return "", badPath
			}
			defer dir.Close()
			if _, err = dir.Readdirnames(1); err != io.EOF {
				return "", busyPath
			}
		}
		return here, nil
	}
}

/** A pre-existing directory is accepted only while empty. Never merge with a user folder. */
func commit(stage, target string) error {
	here, err := destination(target)
	if err != nil {
		return err
	}
	var mode os.FileMode
	if here == target {
		file, err := os.Stat(target)
		if err != nil {
			return err
		}
		mode = file.Mode().Perm()
		if err = syscall.Rmdir(target); err != nil {
			return busyPath
		}
	}
	if err = os.Rename(stage, target); err != nil && here == target {
		_ = os.Mkdir(target, mode)
	}
	return err
}
