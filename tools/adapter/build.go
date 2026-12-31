package main

import (
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

//go:embed kit
var kit embed.FS

var version string

var projectID = regexp.MustCompile(`^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$`)
var semver = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+$`)

type options struct {
	SDK     string `json:"sdk"`
	Folder  string `json:"folder"`
	Project string `json:"project"`
}

type result struct {
	Code   string `json:"code"`
	Detail string `json:"detail,omitempty"`
	Module string `json:"module,omitempty"`
	SHA    string `json:"sha256,omitempty"`
}

type toolchain struct {
	label string
	cc    string
	cxx   string
	link  string
	env   []string
}

type step struct {
	tool string
	args []string
}

/** Return the first external dependency missing from a licensed SDK checkout. */
func missing(sdk string) string {
	files := []string{archive, "include/nvsdk_ngx.h", "include/nvsdk_ngx_defs.h", "include/nvsdk_ngx_vk.h",
		"include/nvsdk_ngx_defs_dlssg.h", "include/nvsdk_ngx_defs_dlssd.h", "include/nvsdk_ngx_defs_vk.h",
		"include/nvsdk_ngx_params.h", "include/nvsdk_ngx_params_dlssg.h", "include/nvsdk_ngx_params_dlssd.h",
		"include/nvsdk_ngx_helpers_vk.h", "include/nvsdk_ngx_helpers_dlssg_vk.h",
		"include/nvsdk_ngx_helpers_dlssd_vk.h"}
	for _, name := range files {
		if !regular(filepath.Join(sdk, name)) {
			return name
		}
	}
	return ""
}

/** Check local files without loading or invoking them. */
func regular(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular() && info.Size() > 0
}

/** Reject relative paths and control characters before invoking a compiler. */
func absolute(path string) bool {
	return filepath.IsAbs(path) && !strings.ContainsAny(path, "\x00\r\n") &&
		(runtime.GOOS != "windows" || len(filepath.VolumeName(path)) == 2)
}

/** Validate the destination without creating a directory or replacing a previous build. */
func (t toolchain) check(o options) result {
	switch {
	case runtime.GOARCH != "amd64" || !semver.MatchString(version):
		return result{Code: "kit"}
	case t.cc == "":
		return result{Code: "compiler"}
	case !absolute(o.SDK):
		return result{Code: "sdk"}
	case !absolute(o.Folder):
		return result{Code: "folder"}
	}
	if first := missing(o.SDK); first != "" {
		return result{Code: "missing", Detail: first}
	}
	if !projectID.MatchString(o.Project) || o.Project == "00000000-0000-0000-0000-000000000000" {
		return result{Code: "project"}
	}
	if info, err := os.Stat(o.Folder); !os.IsNotExist(err) && (err != nil || !info.IsDir()) {
		return result{Code: "folder"}
	}
	if _, err := os.Lstat(filepath.Join(o.Folder, filename)); !os.IsNotExist(err) {
		return result{Code: "exists"}
	}
	return result{Code: "ready"}
}

/** Build inside private storage. The UUID never appears in the compiler arguments. */
func (t toolchain) build(parent context.Context, o options) result {
	if checked := t.check(o); checked.Code != "ready" {
		return checked
	}
	dir, err := os.MkdirTemp("", "Tenon-")
	if err != nil {
		return result{Code: "scratch"}
	}
	defer os.RemoveAll(dir)
	assets, err := fs.Sub(kit, "kit")
	if err != nil || os.CopyFS(dir, assets) != nil || !regular(filepath.Join(dir, "native/render/ngx/live.c")) {
		return result{Code: "kit"}
	}
	header := "#define TENON_NGX_ID \"" + strings.ToLower(o.Project) +
		"\"\n#define TENON_SDK_VERSION \"" + version + "\"\n"
	if os.WriteFile(filepath.Join(dir, "config.h"), []byte(header), 0600) != nil {
		return result{Code: "scratch"}
	}
	ctx, cancel := context.WithTimeout(parent, 4*time.Minute)
	defer cancel()
	for _, s := range t.steps(filepath.Clean(o.SDK)) {
		cmd := exec.CommandContext(ctx, s.tool, s.args...)
		cmd.Dir, cmd.Env, cmd.WaitDelay = dir, t.env, time.Second*3
		quiet(cmd)
		log, err := cmd.CombinedOutput()
		if ctx.Err() != nil {
			return result{Code: "timeout"}
		}
		if err != nil {
			detail := strings.ReplaceAll(string(log), strings.ToLower(o.Project), "…")
			if detail == "" {
				detail = err.Error()
			}
			return result{Code: "compile", Detail: detail[:min(len(detail), 4096)]}
		}
	}
	return publish(filepath.Join(dir, filename), o.Folder)
}

/** Publish only a complete x64 module. Exclusive creation preserves concurrent builds too. */
func publish(path, folder string) result {
	if !validModule(path) {
		return result{Code: "module"}
	}
	src, err := os.Open(path)
	if err != nil {
		return result{Code: "module"}
	}
	defer src.Close()
	if os.MkdirAll(folder, 0755) != nil {
		return result{Code: "folder"}
	}
	dst := filepath.Join(folder, filename)
	file, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if os.IsExist(err) {
		return result{Code: "exists"}
	}
	if err != nil {
		return result{Code: "folder"}
	}
	hash := sha256.New()
	_, copyErr := io.Copy(io.MultiWriter(hash, file), src)
	if closeErr := file.Close(); copyErr != nil || closeErr != nil {
		os.Remove(dst)
		return result{Code: "write"}
	}
	return result{Code: "done", Module: dst, SHA: hex.EncodeToString(hash.Sum(nil))}
}
