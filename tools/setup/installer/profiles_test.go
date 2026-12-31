package main

import (
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

/** A read of the library must leave both a fresh account and damaged data intact. */
func TestPersonalBests(t *testing.T) {
	t.Setenv("TENON_GAME_HOME", "")
	root := filepath.Join(t.TempDir(), "玩家 甲")
	t.Setenv("APPDATA", root)
	t.Setenv("XDG_DATA_HOME", root)
	if len(playerRecords()) != 0 {
		t.Fatal("unexpected records")
	}
	if _, err := os.Stat(root); !os.IsNotExist(err) {
		t.Fatal("library created folders during a read")
	}
	for _, name := range []string{"", "../counterform", "Counterform", "other"} {
		if _, err := prepareProfile(name); !errors.Is(err, badChoice) {
			t.Fatal(name, err)
		}
	}
	want := map[string]int32{"meridian": 519, "counterform": 12, "relay": 673, "flux": 711, "crossing": 1618, "voyage": 485, "lantern": 312}
	for id, n := range want {
		dir, err := prepareProfile(id)
		if err != nil || dir != filepath.Join(root, "Tenon", "Games", id) {
			t.Fatal(dir, err)
		}
		blob, err := json.Marshal(map[string]any{"version": 1, "data": map[string]int32{"best": n}})
		if err != nil {
			t.Fatal(err)
		}
		file := id + ".json"
		if id == "lantern" {
			file = "night-quay.json"
		}
		if err = os.WriteFile(filepath.Join(dir, file), blob, 0600); err != nil || personalBest(id) != n {
			t.Fatal(id, err)
		}
	}
	if !maps.Equal(playerRecords(), want) {
		t.Fatal(playerRecords())
	}
	delete(want, "voyage")
	dir, _ := profilePath("voyage")
	file := filepath.Join(dir, "voyage.json")
	for _, value := range []string{
		"invalid", "", `{"version":1,"data":{}}`, `{"version":2,"data":{"best":1}}`,
		`{"version":1,"data":{"best":-2}}`, `{"version":1,"data":{"best":3.4}}`,
		`{"version":1,"data":{"best":2147483648}}`, `{"version":1,"data":{"best":1}}` + strings.Repeat(" ", 1<<20),
	} {
		if err := os.WriteFile(file, []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
		if personalBest("voyage") != 0 || !maps.Equal(playerRecords(), want) {
			t.Fatal("displayed invalid record")
		}
		if b, err := os.ReadFile(file); err != nil || string(b) != value {
			t.Fatal("changed player data")
		}
	}
}

/** A custom drive or profile directory never falls back into the application folder. */
func TestProfileRoot(t *testing.T) {
	root := filepath.Join(t.TempDir(), "游戏记录")
	t.Setenv("TENON_GAME_HOME", root)
	if got, err := prepareProfile("meridian"); err != nil || got != filepath.Join(root, "meridian") {
		t.Fatal(got, err)
	}
	t.Setenv("TENON_GAME_HOME", "profiles")
	if _, err := prepareProfile("counterform"); !errors.Is(err, badPath) {
		t.Fatal(err)
	}
}

/** Exercise the same account path fallback used by the desktop shortcut. */
func TestReadOnlyHome(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("XDG paths")
	}
	t.Setenv("TENON_GAME_HOME", "")
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_DATA_HOME", "relative")
	want := filepath.Join(home, ".local", "share")
	if got, err := dataHome(); err != nil || got != want {
		t.Fatal(got, err)
	}
	if err := os.WriteFile(filepath.Join(home, ".local"), []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := gameCommand("game", "meridian", "zh"); problem(err) != "profileError" {
		t.Fatal("unexpected fallback to untracked game", err)
	}
}
