package main

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

/** Preserve a nested custom name and never materialize it during a preview. */
func TestPickerSuggestion(t *testing.T) {
	root := t.TempDir()
	custom := filepath.Join(root, "引擎 04", "Kit")
	got, err := picker(custom, false, "")
	if err != nil || got.Path != root || got.Destination != custom {
		t.Fatalf("lost custom path: %+v, %v", got, err)
	}
	if _, err := os.Stat(filepath.Dir(custom)); !os.IsNotExist(err) {
		t.Fatalf("preview created directories: %v", err)
	}
	if err := os.MkdirAll(custom, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(custom, receiptName), []byte("invalid"), 0600); err != nil {
		t.Fatal(err)
	}
	got, err = picker(custom, false, "")
	if err != nil || got.Path != custom || got.Destination != custom {
		t.Fatalf("missed current receipt directory: %+v, %v", got, err)
	}
	if _, _, _, err := receiptAt(custom); err == nil {
		t.Fatal("accepted a malformed receipt")
	}
}

/** Apply the filter before truncation and exclude hidden directories unless requested. */
func TestPickerFilter(t *testing.T) {
	root := t.TempDir()
	for i := 0; i <= 2000; i++ {
		if err := os.Mkdir(filepath.Join(root, fmt.Sprintf("Package %04d", i)), 0700); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"Alpha 引擎", "Beta 引擎", ".Cache 引擎"} {
		if err := os.Mkdir(filepath.Join(root, name), 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, "file 引擎"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	got, err := picker(root, false, "")
	if err != nil || !got.Truncated {
		t.Fatal("unfiltered list should be capped")
	}
	got, err = picker(root, false, " 引擎 ")
	if err != nil || got.Truncated || !slices.Equal(got.Entries, []string{"Alpha 引擎", "Beta 引擎"}) {
		t.Fatal("did not apply visible folder filter")
	}
	got, err = picker(root, true, "CACHE")
	if err != nil || !slices.Equal(got.Entries, []string{".Cache 引擎"}) {
		t.Fatal("did not apply case-insensitive folder filter")
	}
}
