package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

/** Build a tiny self-extracting archive without external dependencies or installed tools. */
func sample(t *testing.T, change func(*index)) (string, string) {
	t.Helper()
	var payload bytes.Buffer
	z := zip.NewWriter(&payload)
	doc := index{Schema: 1, Version: "0.4.0", Platform: runtime.GOOS, Compiler: "0.5.0"}
	put := func(name string, data []byte) {
		f, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = f.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	for _, group := range []string{"editor", "engine", "bid", "games"} {
		data := bytes.Repeat([]byte(group), 100)
		name := "Test Suite/" + group
		put(name, data)
		doc.Files = append(doc.Files, entry{name, int64(len(data)), 0644, group, checksum(data)})
	}
	if change != nil {
		change(&doc)
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	put("release.json", raw)
	if err = z.Close(); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "setup")
	if err = os.WriteFile(file, append([]byte("program"), payload.Bytes()...), 0700); err != nil {
		t.Fatal(err)
	}
	return file, checksum(raw)
}

func testKit(t *testing.T, change func(*index)) (*archive, machine, options) {
	t.Helper()
	a, err := inspect(sample(t, change))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.zip.Close() })
	m := machine{Version: a.Version, Compiler: a.Compiler, Sizes: a.sizes,
		Path: filepath.Join(t.TempDir(), "项目 Folder"), Available: true, Locale: "zh"}
	return a, m, m.defaults()
}

func TestReleaseIndex(t *testing.T) {
	cases := map[string]func(*index){
		"version":   func(i *index) { i.Schema++ },
		"platform":  func(i *index) { i.Platform = "unused" },
		"group":     func(i *index) { i.Files[0].Group = "optional" },
		"length":    func(i *index) { i.Files[0].Bytes++ },
		"duplicate": func(i *index) { i.Files[1] = i.Files[0] },
		"omitted":   func(i *index) { i.Files = i.Files[:3] },
		"relative":  func(i *index) { i.Files[0].Path = "../other" },
	}
	for name, fn := range cases {
		t.Run(name, func(t *testing.T) {
			if _, err := inspect(sample(t, fn)); !errors.Is(err, damaged) {
				t.Fatalf("package error = %v", err)
			}
		})
	}
	path, _ := sample(t, nil)
	if _, err := inspect(path, checksum(nil)); !errors.Is(err, damaged) {
		t.Fatalf("mismatched index returned %v", err)
	}
}

func TestPrivateStage(t *testing.T) {
	for _, action := range []string{"success", "damaged", "cancel", "occupied"} {
		t.Run(action, func(t *testing.T) {
			a, m, o := testKit(t, func(i *index) {
				if action == "damaged" {
					i.Files[3].SHA256 = checksum(nil)
				}
			})
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			var last progress
			err := a.install(ctx, m, o, func(state progress) {
				if state.Current < last.Current || state.Current > state.Total {
					t.Fatalf("invalid progress %+v", state)
				}
				last = state
				if action == "cancel" && state.Current > 0 {
					cancel()
				}
				if action == "occupied" && state.Phase == "commit" {
					if err := os.WriteFile(m.Path, []byte("unrelated"), 0600); err != nil {
						t.Fatal(err)
					}
				}
			})
			switch action {
			case "success":
				if err != nil || last.Phase != "done" || last.Current != o.estimate(m).Size {
					t.Fatalf("install status = %+v, %v", last, err)
				}
				for _, file := range a.Files {
					raw, err := os.ReadFile(filepath.Join(m.Path, file.Path))
					if err != nil || checksum(raw) != file.SHA256 {
						t.Fatalf("installed file %s", file.Path)
					}
				}
			case "occupied":
				data, _ := os.ReadFile(m.Path)
				if err == nil || string(data) != "unrelated" {
					t.Fatal("unexpectedly replaced an existing file")
				}
			default:
				if problem(err) != map[string]string{"cancel": "cancelled", "damaged": "damaged"}[action] {
					t.Fatalf("unexpected error %v", err)
				}
				if _, err := os.Stat(m.Path); !os.IsNotExist(err) {
					t.Fatal("partial destination")
				}
			}
			names, err := filepath.Glob(filepath.Join(filepath.Dir(m.Path), ".tenon-stage-*"))
			if err != nil || len(names) > 0 {
				t.Fatalf("staging directory left over: %v", names)
			}
		})
	}
}
