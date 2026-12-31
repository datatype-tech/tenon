package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

/** Produce two self-contained clients from a shared block and ordered private tails. */
func gamesKit(t *testing.T, scenario string) (string, string) {
	t.Helper()
	table := map[string][]string{}
	doc := distribution{index: index{Schema: 1, Version: "0.4.0", Platform: runtime.GOOS, Compiler: "0.5.0"}, GameBlocks: table}
	parts := make(map[string][]byte)
	for _, group := range []string{"editor", "engine", "bid"} {
		body := []byte(group)
		parts[group] = body
		doc.Files = append(doc.Files, entry{group, int64(len(body)), 0644, group, checksum(body)})
	}
	base := bytes.Repeat([]byte("common"), 16000)
	if scenario == "oversized" {
		base = bytes.Repeat([]byte{1}, 128<<10+1)
	}
	shared := checksum(base)
	parts[blockPrefix+shared] = base
	for _, title := range []string{"熔核", "Meridian"} {
		key := "Games/" + title + "/game"
		body := bytes.Join([][]byte{base, []byte(title), base}, nil)
		tail := checksum([]byte(title))
		parts[blockPrefix+tail] = []byte(title)
		table[key] = []string{shared, tail, shared}
		doc.Files = append(doc.Files, entry{key, int64(len(body)), 0755, "games", checksum(body)})
	}
	first := &doc.Files[3]
	path := first.Path
	switch scenario {
	case "missing":
		delete(parts, blockPrefix+shared)
	case "unexpected":
		parts[blockPrefix+checksum(nil)] = []byte{1}
	case "both":
		parts[path] = base
	case "wrong length":
		first.Bytes--
	case "wrong group":
		first.Group = "editor"
	case "empty":
		table[path] = nil
	case "wrong path":
		first.Path = "Games/NoPlayer"
		table[first.Path] = table[path]
		delete(table, path)
	case "extra index":
		table["Games/Missing/game"] = []string{shared}
	case "bad data":
		parts[blockPrefix+shared][42]++
	case "bad order":
		table[path][0], table[path][1] = table[path][1], table[path][0]
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	parts["release.json"] = raw
	var payload bytes.Buffer
	z := zip.NewWriter(&payload)
	for name, data := range parts {
		file, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = file.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err = z.Close(); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "setup")
	if err = os.WriteFile(file, append([]byte("host"), payload.Bytes()...), 0700); err != nil {
		t.Fatal(err)
	}
	return file, checksum(raw)
}

func TestBlockManifest(t *testing.T) {
	for _, name := range []string{"oversized", "missing", "unexpected", "both", "wrong length",
		"wrong group", "empty", "wrong path", "extra index"} {
		if _, err := inspect(gamesKit(t, name)); err != damaged {
			t.Fatal(name, err)
		}
	}
}

func TestBlockInstall(t *testing.T) {
	for _, name := range []string{"install", "add", "bad data", "bad order", "cancel"} {
		t.Run(name, func(t *testing.T) {
			a, err := inspect(gamesKit(t, name))
			if err != nil {
				t.Fatal(err)
			}
			defer a.zip.Close()
			m := machine{Version: a.Version, Compiler: a.Compiler, Sizes: a.sizes,
				Path: filepath.Join(t.TempDir(), "安装 Tenon"), Available: true, Locale: "zh"}
			o := m.defaults()
			o.Games = name != "add"
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			err = a.install(ctx, m, o, func(p progress) {
				if name == "cancel" && p.Group == "games" {
					cancel()
				}
			})
			if name != "install" && name != "add" {
				want := damaged
				if name == "cancel" {
					want = stopped
				}
				if err != want {
					t.Fatalf("expected %v, got %v", want, err)
				}
				if _, err := os.Stat(o.Path); !os.IsNotExist(err) {
					t.Fatal("published partial client")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			q, err := a.installed(o.Path)
			if err != nil {
				t.Fatal(err)
			}
			if name == "add" {
				if _, err = a.extend(ctx, q, []string{"games"}, m, ignoreUpdate); err != nil {
					t.Fatal(err)
				}
				if q, err = a.installed(o.Path); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := os.Stat(filepath.Join(o.Path, blockPrefix)); !os.IsNotExist(err) {
				t.Fatal("published temporary blocks")
			}
			receipt, err := os.ReadFile(filepath.Join(o.Path, receiptName))
			if err != nil || bytes.Contains(receipt, []byte("gameBlocks")) {
				t.Fatal("unexpected block index in local receipt", err)
			}
			writeSample(t, filepath.Join(o.Path, a.Files[3].Path))
			state, err := a.repair(ctx, q, nil, ignoreUpdate)
			if err != nil || state.Repaired != 1 {
				t.Fatal(state, err)
			}
			kept(t, filepath.Join(state.Backup, a.Files[3].Path))
			if _, err = a.verify(ctx, q, ignoreUpdate); err != nil {
				t.Fatal(err)
			}
		})
	}
}
