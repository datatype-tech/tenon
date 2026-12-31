package main

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

/** Run the complete check and launch sequence with a tiny executable that
 * reports its exact arguments, including the working directory and trace flag.
 */
func TestLibraryProbe(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("POSIX test player")
	}
	c := session(nil, machine{})
	c.library = true
	c.installed = t.TempDir()
	file := filepath.Join(c.installed, "Games", "Meridian", "game")
	if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
		t.Fatal(err)
	}
	write := func(path, content string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(content), 0700); err != nil {
			t.Fatal(err)
		}
	}
	temp := filepath.Join(c.installed, "玩家 01")
	t.Setenv("TENON_GAME_HOME", temp)
	t.Setenv("TENON_NGX_MODULE_PATH", "")
	t.Setenv("TENON_NGX_TRACE", "0")
	write(file, `#!/bin/sh
if [ "$TENON_NGX_TRACE" = "1" ]; then
    printf '%s\n' "$@" > "$0.check"
    pwd > "$0.cwd"
    echo 'TEST ONLY | guide recorder' >&2
    echo 'Tenon | Vulkan NGX DLSS 640x360 -> 1280x720 preset=1 model=- target=0'
    exit 0
fi
echo "$@" > "$0.launch"
`)
	plan := libraryPreset()
	if result, err := c.probeGame("meridian", &plan, false); err != nil || result.Status != "missing" {
		t.Fatal(result, err)
	}
	write(filepath.Join(filepath.Dir(file), "libtenon_ngx.so"), "test")
	if _, err := c.playConfigured("meridian", "en", &plan); err == nil {
		t.Fatal("unverified launch")
	}
	result, err := c.probeGame("meridian", &plan, false)
	if err != nil || result.Status != "ready" || !result.Test {
		t.Fatal(result, err)
	}
	if _, err := os.Stat(temp); !os.IsNotExist(err) {
		t.Fatal("created a player directory while probing")
	}
	cwd, _ := os.ReadFile(file + ".cwd")
	if len(cwd) == 0 || filepath.Base(strings.TrimSpace(string(cwd))) == "." {
		t.Fatal("missing working directory")
	}
	if _, err := os.Stat(strings.TrimSpace(string(cwd))); !os.IsNotExist(err) {
		t.Fatal("probe left a directory")
	}
	changed := plan
	changed.Rays = true
	if _, err := c.playConfigured("meridian", "en", &changed); err == nil {
		t.Fatal("different plan was accepted")
	}
	if _, err = c.playConfigured("meridian", "en", &plan); err != nil {
		t.Fatal(err)
	}
	for end := time.Now().Add(4 * time.Second); time.Now().Before(end); {
		c.Lock()
		done := len(c.players) == 0
		c.Unlock()
		if done {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	launched, _ := os.ReadFile(file + ".launch")
	checked, _ := os.ReadFile(file + ".check")
	args, _ := plan.arguments()
	if string(launched) != "--lang en --save-dir . "+strings.Join(args, " ")+"\n" ||
		string(checked) != strings.Join(args, "\n")+"\n--dlss-info\n--headless\n--no-audio\n" {
		t.Fatal(string(launched), string(checked))
	}
	write(file, "#!/bin/sh\nexit 77\n")
	result, err = c.probeGame("meridian", &plan, false)
	if err != nil || result.Status != "unsupported" {
		t.Fatal(err, result)
	}
	if _, err = c.playConfigured("meridian", "en", &plan); err == nil {
		t.Fatal("failed recheck still enabled launch")
	}
}

func TestProbeBounds(t *testing.T) {
	var logs probeLog
	large := make([]byte, 128*1024)
	for range 2 {
		if n, err := logs.Write(large); n != len(large) || err != nil {
			t.Fatal(n, err)
		}
	}
	if logs.data.Len() != 64*1024 {
		t.Fatal(logs.data.Len())
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if r := probeDevice(ctx, "invalid", libraryPreset(), nil, false); r.Status != "timeout" {
		t.Fatal(r)
	}
}
