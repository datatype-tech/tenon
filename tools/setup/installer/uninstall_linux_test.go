package main

import (
	"os"
	"path/filepath"
	"testing"
)

/** Shortcut cleanup only applies to a matching menu entry in a private test desktop. */
func TestMenuOwnership(t *testing.T) {
	t.Setenv("XDG_DATA_HOME", t.TempDir())
	dest := filepath.Join(t.TempDir(), "有 空格 $50%")
	if err := shortcut(dest); err != nil {
		t.Fatal(err)
	}
	path, err := menuPath()
	if err != nil {
		t.Fatal(err)
	}
	if err := removeShortcut(dest + "-other"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatal("other build's shortcut lost", err)
	}
	if err := removeShortcut(dest); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("menu entry retained", err)
	}
	writeSample(t, path)
	if err := removeShortcut(dest); err != nil {
		t.Fatal(err)
	}
	kept(t, path)
}
