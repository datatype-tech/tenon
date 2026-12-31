package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func sampleRepair(t *testing.T) (*archive, machine, options, quote) {
	t.Helper()
	a, m, o := testKit(t, nil)
	if err := a.install(t.Context(), m, o, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	q, err := a.installed(o.Path)
	if err != nil {
		t.Fatal(err)
	}
	return a, m, o, q
}

func writeSample(t *testing.T, path string) {
	t.Helper()
	if err := os.WriteFile(path, []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
}

func kept(t *testing.T, path string) {
	t.Helper()
	if data, err := os.ReadFile(path); err != nil || string(data) != "keep" {
		t.Fatal("lost original", path, err)
	}
}

func TestRepairBackup(t *testing.T) {
	a, m, o, q := sampleRepair(t)
	original := filepath.Join(o.Path, a.Files[0].Path)
	extra := filepath.Join(o.Path, "personal project")
	healthy := filepath.Join(o.Path, a.Files[2].Path)
	before, err := os.Stat(healthy)
	if err != nil {
		t.Fatal(err)
	}
	writeSample(t, original)
	writeSample(t, extra)
	if err := os.Remove(filepath.Join(o.Path, a.Files[1].Path)); err != nil {
		t.Fatal(err)
	}
	c := session(a, m)
	if _, err := c.maintenance(o, true); !errors.Is(err, badChoice) {
		t.Fatal("repair without a review", err)
	}
	report, err := a.verify(t.Context(), q, ignoreUpdate)
	if err != invalidFiles || report.Failed != 2 {
		t.Fatal(err, report)
	}
	state, err := a.repair(t.Context(), q, report.broken, ignoreUpdate)
	if err != nil || state.Phase != "repaired" || state.Repaired != 2 || state.Checked != len(a.Files) ||
		filepath.Dir(state.Backup) != q.Path {
		t.Fatal(err, state)
	}
	kept(t, filepath.Join(state.Backup, a.Files[0].Path))
	kept(t, extra)
	after, err := os.Stat(healthy)
	if err != nil || !sameTarget(before, after) {
		t.Fatal("healthy file was replaced")
	}
	state, err = a.repair(t.Context(), q, nil, ignoreUpdate)
	if err != nil || state.Phase != "verified" || state.Backup != "" {
		t.Fatal(err, state)
	}
}

func TestRepairMissingDirectory(t *testing.T) {
	a, _, _, q := sampleRepair(t)
	if err := os.RemoveAll(filepath.Join(q.Path, "Test Suite")); err != nil {
		t.Fatal(err)
	}
	state, err := a.repair(t.Context(), q, nil, ignoreUpdate)
	if err != nil || state.Repaired != len(a.Files) || state.Backup != "" {
		t.Fatal(err, state)
	}
}

func TestRepairUnchangedOnCancel(t *testing.T) {
	a, _, _, q := sampleRepair(t)
	name := filepath.Join(q.Path, a.Files[0].Path)
	writeSample(t, name)
	for _, phase := range []string{"rescan", "repair", "restoring"} {
		ctx, cancel := context.WithCancel(t.Context())
		_, err := a.repair(ctx, q, nil, func(p progress) {
			if p.Phase == phase {
				cancel()
			}
		})
		cancel()
		if !errors.Is(err, stopped) {
			t.Fatal(phase, err)
		}
		kept(t, name)
		if items, err := os.ReadDir(q.Path); err != nil || len(items) != 2 {
			t.Fatal("leftover stage", items, err)
		}
	}
}

/** Never replace a second file if it appeared after the user reviewed the first. */
func TestRescanChanges(t *testing.T) {
	a, _, _, q := sampleRepair(t)
	name := filepath.Join(q.Path, a.Files[0].Path)
	writeSample(t, name)
	state, _ := a.verify(t.Context(), q, ignoreUpdate)
	writeSample(t, filepath.Join(q.Path, a.Files[1].Path))
	if _, err := a.repair(t.Context(), q, state.broken, ignoreUpdate); !errors.Is(err, changed) {
		t.Fatal("stale repair was accepted", err)
	}
	kept(t, name)
}

/** Cause a late conflict between extraction and publication. */
func TestRepairRollback(t *testing.T) {
	a, _, _, q := sampleRepair(t)
	name := filepath.Join(q.Path, a.Files[0].Path)
	later := filepath.Join(q.Path, a.Files[1].Path)
	writeSample(t, name)
	if err := os.Remove(later); err != nil {
		t.Fatal(err)
	}
	state, err := a.repair(t.Context(), q, nil, func(p progress) {
		if p.Phase == "restoring" {
			writeSample(t, later)
		}
	})
	if !errors.Is(err, changed) || state.Backup != "" {
		t.Fatal(err, state)
	}
	kept(t, name)
	kept(t, later)
}

func TestRepairDirectoryConflict(t *testing.T) {
	a, _, _, q := sampleRepair(t)
	name := filepath.Join(q.Path, a.Files[0].Path)
	if err := os.Remove(name); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(name, 0700); err != nil {
		t.Fatal(err)
	}
	extra := filepath.Join(name, "draft")
	writeSample(t, extra)
	if _, err := a.repair(t.Context(), q, nil, ignoreUpdate); !errors.Is(err, changed) {
		t.Fatal(err)
	}
	kept(t, extra)
}

func TestRepairAlias(t *testing.T) {
	a, _, _, q := sampleRepair(t)
	sub := filepath.Join(q.Path, "Test Suite")
	other := filepath.Join(q.Path, "personal")
	if err := os.Rename(sub, other); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("personal", sub); err != nil {
		t.Skip(err)
	}
	info, linkErr := os.Lstat(sub)
	if runtime.GOOS == "windows" && os.IsNotExist(linkErr) {
		t.Skip("Windows host returned success without creating the directory link")
	}
	if linkErr != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Fatal("host did not create a link", info, linkErr)
	}
	name := filepath.Join(other, filepath.Base(a.Files[0].Path))
	writeSample(t, name)
	if _, err := a.repair(t.Context(), q, nil, ignoreUpdate); !errors.Is(err, changed) {
		t.Fatal(err)
	}
	kept(t, name)
}
