package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

/** A player double records the actual environment received after process creation.
 * Only checked runs receive the override, even when the parent supplies its own path.
 */
func TestAdapterChildScope(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("requires POSIX test player")
	}
	c := session(nil, machine{})
	c.library = true
	c.installed = t.TempDir()
	adapter, data := adapterFixture(t, c.installed)
	a, ok := identifyAdapter(adapter)
	if !ok {
		t.Fatal("adapter identification failed")
	}
	runtimeDir := filepath.Join(c.installed, "运行库 目录")
	if err := os.Mkdir(runtimeDir, 0700); err != nil {
		t.Fatal(err)
	}
	fileRuntime := runtimeFixture(t, runtimeDir, "dlss", data[:512])
	var trusted bool
	a.features, trusted = identifyRuntime(fileRuntime)
	if !trusted {
		t.Fatal("invalid runtime fixture")
	}
	c.replaceAdapter(a)
	file := filepath.Join(c.installed, "Games", "Meridian", "game")
	if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
		t.Fatal(err)
	}
	body := `#!/bin/sh
if [ "$TENON_NGX_TRACE" = 1 ]; then
    printf '%s|%s' "$TENON_NGX_MODULE_PATH" "$TENON_NGX_RUNTIME_DIR" > "$0.probe"
    echo 'TEST ONLY | guide recorder' >&2
    echo 'Tenon | Vulkan NGX DLSS 640x360 -> 1280x720 preset=1 model=- target=0'
else
    printf '%s|%s' "$TENON_NGX_MODULE_PATH" "$TENON_NGX_RUNTIME_DIR" > "$0.play"
fi
`
	if err := os.WriteFile(file, []byte(body), 0700); err != nil {
		t.Fatal(err)
	}
	inherited := filepath.Join(c.installed, "existing.so")
	t.Setenv("TENON_NGX_MODULE_PATH", inherited)
	t.Setenv("TENON_NGX_RUNTIME_DIR", "inherited-runtime")
	t.Setenv("TENON_NGX_TRACE", "0")
	t.Setenv("TENON_GAME_HOME", filepath.Join(c.installed, "profile"))
	plan := libraryPreset()
	check := func(suffix, want string) {
		t.Helper()
		got, err := os.ReadFile(file + suffix)
		if want == adapter {
			want += "|" + runtimeDir
		} else {
			want += "|inherited-runtime"
		}
		if err != nil || string(got) != want || os.Getenv("TENON_NGX_MODULE_PATH") != inherited ||
			os.Getenv("TENON_NGX_RUNTIME_DIR") != "inherited-runtime" {
			t.Fatal(err, string(got), want)
		}
	}
	if r, err := c.probeGame("meridian", &plan, false); err != nil || r.Status != "ready" {
		t.Fatal(r, err)
	}
	check(".probe", adapter)
	play := func(p *devicePlan, want string) {
		t.Helper()
		if _, err := c.playConfigured("meridian", "zh", p); err != nil {
			t.Fatal(err)
		}
		for end := time.Now().Add(3 * time.Second); time.Now().Before(end); {
			c.Lock()
			done := len(c.players) == 0
			c.Unlock()
			if done {
				check(".play", want)
				return
			}
			time.Sleep(5 * time.Millisecond)
		}
		t.Fatal("test player did not finish")
	}
	play(&plan, adapter)
	play(nil, inherited)
	data[len(data)-1]++
	if err := os.WriteFile(adapter, data, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := c.playConfigured("meridian", "en", &plan); err != badChoice {
		t.Fatal(err)
	}
	if r, err := c.probeGame("meridian", &plan, false); err != nil || r.Status != "missing" {
		t.Fatal(r, err)
	}
}
