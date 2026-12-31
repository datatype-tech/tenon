package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

/** Verify each localized game has a distinct install path and full control legend. */
func TestGameCatalog(t *testing.T) {
	ids, folders := map[string]bool{}, map[string]bool{}
	if len(games) != 13 {
		t.Fatalf("unexpected game count %d", len(games))
	}
	for _, g := range games {
		folder := strings.ToLower(g.Name)
		if ids[g.Project] || folders[folder] || gameFolder(g.Project) != g.Name ||
			g.Title == "" || g.Genre == "" || g.Category == "" || g.Controls == "" || g.Keys == "" ||
			g.Project == "" || folder == "" || filepath.Base(folder) != folder {
			t.Errorf("invalid catalog entry %+v", g)
		}
		ids[g.Project], folders[folder] = true, true
	}
}

/** Launchers expose no setup operations and can only edit catalog templates. */
func TestArcadeOperations(t *testing.T) {
	_, m, o := testKit(t, nil)
	c := session(nil, m)
	c.library, c.installed, c.preferred = true, o.Path, "optics"
	if err := os.MkdirAll(filepath.Join(c.installed, "Editor"), 0755); err != nil {
		t.Fatal(err)
	}
	writeSample(t, filepath.Join(c.installed, editorFile))
	c.work.url = "http://127.0.0.1:18791/"
	request := func(op, input string) (any, error) {
		dec := json.NewDecoder(strings.NewReader(input))
		dec.DisallowUnknownFields()
		return c.request(op, dec)
	}
	input := `{"game":"counterform","language":"en"}`
	result, err := request("edit", input)
	if err != nil || result.(map[string]string)["url"] != c.work.url+"?lang=en&template=counterform" {
		t.Fatal(result, err)
	}
	for _, action := range []string{"projects", "editor", "install", "uninstall", "verify", "library", "add", "quote"} {
		if _, err := request(action, input); !errors.Is(err, badChoice) {
			t.Errorf("unexpected %s result %v", action, err)
		}
	}
	for _, value := range []string{`{}`, `{"game":"missing","language":"en"}`,
		`{"game":"duet","language":"other"}`, input + "{}", `{"path":"/","game":"duet","language":"en"}`} {
		if _, err := request("play", value); !errors.Is(err, badChoice) {
			t.Fatal(value, err)
		}
	}
	if _, err := request("play", input); !errors.Is(err, badPath) {
		t.Fatal(err)
	}
	if announcedURL("Tenon projects "+c.work.url, "Editor") != "" {
		t.Fatal("accepted the wrong program")
	}
}

/** Observe an actual child lifecycle, including repeat clicks and launcher arguments. */
func TestLibrarySession(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("uses a POSIX child")
	}
	_, m, o := testKit(t, nil)
	c := session(nil, m)
	c.installed = o.Path
	put := func(name, script string) string {
		file := filepath.Join(c.installed, name)
		if err := os.MkdirAll(filepath.Dir(file), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte("#!/bin/sh\n"+script), 0700); err != nil {
			t.Fatal(err)
		}
		return file
	}
	waitFor := func(condition func() bool) {
		for end := time.Now().Add(4 * time.Second); time.Now().Before(end); {
			if condition() {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatal("child did not reach the expected state")
	}
	root := filepath.Join(t.TempDir(), "玩家 01")
	t.Setenv("XDG_DATA_HOME", root)
	t.Setenv("TENON_GAME_HOME", "")
	app := put("Tenon-Games", `echo "$@" > "$0.out"`)
	if err := c.showGames("counterform", "zh"); err != nil {
		t.Fatal(err)
	}
	waitFor(func() bool {
		out, _ := os.ReadFile(app + ".out")
		return string(out) == "--lang zh --game counterform\n"
	})
	c.library = true
	file := put("Games/Counterform/game", `echo "$@" >> "$0.out"
pwd > "$0.cwd"
for i in 1 2 3 4 5 6 7 8 9 10 ; do test -e "$0.finish" && exit 0 ; sleep 0.15 ; done
exit 2`)
	for i := 0; i < 2; i++ {
		status, err := c.playGame("counterform", "en")
		if err != nil || status["counterform"] != "running" {
			t.Fatal(err, status)
		}
		delete(status, "counterform")
	}
	if err := os.WriteFile(file+".finish", nil, 0600); err != nil {
		t.Fatal(err)
	}
	waitFor(func() bool {
		c.Lock()
		defer c.Unlock()
		return len(c.players) == 0
	})
	output, err := os.ReadFile(file + ".out")
	if err != nil || string(output) != "--lang en --save-dir .\n" {
		t.Fatal(string(output), err)
	}
	dir, err := os.ReadFile(file + ".cwd")
	if err != nil || string(dir) != filepath.Join(root, "Tenon", "Games", "counterform")+"\n" {
		t.Fatal(string(dir), err)
	}
}
