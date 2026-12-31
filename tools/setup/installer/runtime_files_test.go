package main

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

/** Inert PE and ELF headers exercise file handling without any vendor redistributable. */
func runtimeFixture(t *testing.T, dir, code string, data []byte) string {
	t.Helper()
	name := "libnvidia-ngx-" + code + ".so.310.9.16"
	if runtime.GOOS == "windows" {
		name = "nvngx_" + code + ".dll"
	}
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestRuntimeNames(t *testing.T) {
	for _, item := range []struct{ platform, name, want string }{
		{"linux", "libnvidia-ngx-dlss.so.310.9.16", "dlss"},
		{"linux", "libnvidia-ngx-dlssg.so", "dlssg"},
		{"linux", "libnvidia-ngx-dlssd.so.1", "dlssd"},
		{"windows", "NVNGX_DLSSG.DLL", "dlssg"},
		{"windows", "nvngx_dlssd.dll", "dlssd"},
		{"windows", "nvngx_dlss.dll", "dlss"},
		{"windows", "nvngx_dlss.dll.old", ""},
		{"windows", "tenon_ngx.dll", ""},
		{"linux", "libnvidia-ngx-dlss.so.1x", ""},
		{"linux", "libnvidia-ngx-dlss.so.", ""},
		{"linux", "libnvidia-ngx-dlss.so..2", ""},
		{"linux", "libnvidia-ngx-dlss.so.bak", ""},
		{"linux", "nvngx_dlss.dll", ""},
	} {
		if got := runtimeFeature(item.name, item.platform); got != item.want {
			t.Fatal(item, got)
		}
	}
}

func TestRuntimeDirectory(t *testing.T) {
	dir := t.TempDir()
	module, data := adapterFixture(t, dir)
	data = bytes.Clone(data[:512])
	first := runtimeFixture(t, dir, "dlss", data)
	for _, name := range []string{module, filepath.Base(first), first + "\n", first + ".test", dir} {
		if _, ok := identifyRuntime(name); ok {
			t.Fatal(name)
		}
	}
	if _, ok := identifyAdapter(first); ok {
		t.Fatal("runtime used as an adapter")
	}
	r, ok := identifyRuntime(first)
	if !ok || len(r.files) != 1 || r.files[0].Hash != fmt.Sprintf("%x", sha256.Sum256(data)) || !r.unchanged(true) {
		t.Fatal(r, ok)
	}
	other := runtimeFixture(t, dir, "dlssd", data)
	if r.unchanged(false) || r.unchanged(true) {
		t.Fatal("new feature ignored")
	}
	for _, bad := range [][]byte{nil, make([]byte, 512)} {
		runtimeFixture(t, dir, "dlssd", bad)
		if _, ok := identifyRuntime(first); ok {
			t.Fatal("invalid sibling accepted")
		}
	}
	if err := os.Remove(other); err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS == "windows" {
		return
	}
	alias := filepath.Join(dir, "libnvidia-ngx-dlss.so")
	if err := os.Symlink(filepath.Base(first), alias); err != nil {
		t.Fatal(err)
	}
	both, ok := identifyRuntime(alias)
	if !ok || len(both.files) != 2 || both.files[0].Hash != both.files[1].Hash || !both.unchanged(true) {
		t.Fatal(both, ok)
	}
	if err := os.Remove(alias); err != nil {
		t.Fatal(err)
	}
	outside := runtimeFixture(t, t.TempDir(), "dlss", data)
	relative, err := filepath.Rel(dir, outside)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(relative, alias); err != nil {
		t.Fatal(err)
	}
	if _, ok := identifyRuntime(first); ok || both.unchanged(false) {
		t.Fatal("external alias followed")
	}
}
