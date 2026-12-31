package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestAutomaticSelection(t *testing.T) {
	_, m, o := testKit(t, nil)
	for _, test := range []struct {
		available, compatible, engine bool
		mode, result                  string
	}{
		{true, false, true, "auto", "install"},
		{true, true, true, "auto", "skip"},
		{true, true, true, "install", "install"},
		{true, false, true, "skip", "skip"},
		{true, false, false, "auto", "skip"},
		{false, false, false, "auto", "skip"},
		{false, false, true, "auto", "options"},
		{true, true, false, "install", "options"},
		{true, false, true, "unknown", "options"},
	} {
		m.Available, m.Compatible = test.available, test.compatible
		o.Engine, o.Bid = test.engine, test.mode
		q := o.estimate(m)
		got := q.Error
		if got == "" {
			got = "skip"
			if q.Selected["bid"] {
				got = "install"
			}
		}
		if got != test.result {
			t.Errorf("options %+v gave %q", test, got)
		}
	}
	if _, err := os.Stat(m.Path); !os.IsNotExist(err) {
		t.Fatal("quoting created the target")
	}
}

func TestEditorOnly(t *testing.T) {
	a, m, o := testKit(t, nil)
	if err := os.Mkdir(o.Path, 0755); err != nil {
		t.Fatal(err)
	}
	o.Engine, o.Games = false, false
	q := o.estimate(m)
	if q.Size != a.sizes["editor"] || q.Error != "" {
		t.Fatalf("quote = %+v", q)
	}
	if err := a.install(context.Background(), m, o, func(progress) {}); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(o.Path, receiptName))
	var doc index
	if err != nil || json.Unmarshal(raw, &doc) != nil || len(doc.Files) != 1 || doc.Files[0].Group != "editor" {
		t.Fatal("receipt contains unselected files")
	}
	if problemCode := o.estimate(m).Error; problemCode != "occupied" {
		t.Errorf("second install error = %q", problemCode)
	}
	if files, err := os.ReadDir(filepath.Join(o.Path, "Test Suite")); err != nil || len(files) != 1 {
		t.Fatal("unselected components were installed")
	}
}

func TestDestination(t *testing.T) {
	root := t.TempDir()
	for _, path := range []string{"", "relative", root + "/../child", root + "/./child", root + "\nfile", root + " "} {
		if _, err := destination(path); err == nil {
			t.Errorf("accepted %q", path)
		}
	}
	if runtime.GOOS != "windows" {
		if err := os.Symlink(root, root+"/linked"); err != nil {
			t.Fatal(err)
		}
		if _, err := destination(root + "/linked/app"); err == nil {
			t.Fatal("followed a linked parent")
		}
	}
	if dir, err := picker(root, false, ""); err != nil || dir.Destination != filepath.Join(root, "Tenon") {
		t.Fatalf("picker %+v, %v", dir, err)
	}
}

func TestCompilerDiscovery(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the Windows installer uses WSL")
	}
	dir := t.TempDir()
	t.Setenv("PATH", dir)
	t.Setenv("BID", "")
	kit := &archive{index: index{Compiler: "0.5.0"}}
	write := func(name, script string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("#!/bin/sh\n"+script+"\n"), 0755); err != nil {
			t.Fatal(err)
		}
	}
	if m := detect(kit); m.Compatible || m.Existing != "" {
		t.Fatal("reported a missing compiler")
	}
	write("bid", "echo 'bid 0.5.0 (LLVM 18.1.3)'")
	if m := detect(kit); m.Compatible || m.Existing != kit.Compiler {
		t.Fatal("missing binding generator")
	}
	for _, broken := range []string{"exit 1", "exit 0", `printf garbage > "$3"`} {
		write("bid-bind", broken)
		m := detect(kit)
		if m.Compatible || m.Bindings || m.Binder == "" || !m.defaults().selectGroups(m)["bid"] {
			t.Fatal("unusable generator must select the bundled SDK")
		}
	}
	write("bid-bind", `read -r sample symbol abi
printf '"%s", "%s"\n' "$symbol" "$abi" > "$3"`)
	if m := detect(kit); m.Compatible || !m.Bindings || m.Typechecked || !m.defaults().selectGroups(m)["bid"] {
		t.Fatal("accepted version output instead of a type check")
	}
	write("bid", testCompiler)
	if !detect(kit).Compatible {
		t.Fatal("did not recognize installed tools")
	}
	write("bid", "echo 'bid 0.4.0 (LLVM 18.1.3)'")
	if detect(kit).Compatible {
		t.Fatal("accepted the wrong compiler")
	}
}
