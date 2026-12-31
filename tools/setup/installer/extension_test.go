package main

import (
	"context"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"testing"
)

func baseEditor(t *testing.T) (*archive, machine, quote) {
	t.Helper()
	a, m, o := testKit(t, nil)
	o.Engine, o.Games = false, false
	if err := a.install(t.Context(), m, o, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	q, err := a.installed(o.Path)
	if err != nil {
		t.Fatal(err)
	}
	return a, m, q
}

func TestExtendGroups(t *testing.T) {
	a, m, q := baseEditor(t)
	for _, groups := range [][]string{nil, {"editor"}, {"bid"}, {"games", "games"}, {"other"}} {
		if _, err := a.extend(t.Context(), q, groups, m, ignoreUpdate); !errors.Is(err, badChoice) {
			t.Fatalf("accepted groups %q", groups)
		}
	}
	m.Available = false
	if _, err := a.extend(t.Context(), q, []string{"engine"}, m, ignoreUpdate); !errors.Is(err, badChoice) {
		t.Fatal("unavailable engine")
	}
	extra := filepath.Join(q.Path, "user file")
	writeSample(t, extra)
	original := filepath.Join(q.Path, a.Files[0].Path)
	old, err := os.Stat(original)
	if err != nil {
		t.Fatal(err)
	}
	state, err := a.extend(t.Context(), q, []string{"games"}, m, ignoreUpdate)
	if err != nil || state.Checked != 2 || state.Phase != "added" || !state.Selected["games"] {
		t.Fatalf("%+v %v", state, err)
	}
	if _, err = a.extend(t.Context(), q, []string{"games"}, m, ignoreUpdate); !errors.Is(err, changed) {
		t.Fatal("accepted a stale receipt")
	}
	q, err = a.installed(q.Path)
	if err != nil {
		t.Fatal(err)
	}
	m.Available = true
	state, err = a.extend(t.Context(), q, []string{"bid", "engine"}, m, ignoreUpdate)
	if err != nil || state.Checked != 4 || len(state.Selected) != 4 {
		t.Fatalf("%+v %v", state, err)
	}
	now, err := os.Stat(original)
	if err != nil || !sameTarget(old, now) {
		t.Fatal("existing editor changed")
	}
	kept(t, extra)
}

func TestExtendAbort(t *testing.T) {
	a, m, q := baseEditor(t)
	for _, phase := range []string{"rescan", "adding", "commit"} {
		ctx, cancel := context.WithCancel(t.Context())
		_, err := a.extend(ctx, q, []string{"engine", "bid"}, m, func(p progress) {
			if p.Phase == phase {
				cancel()
			}
		})
		cancel()
		if !errors.Is(err, stopped) {
			t.Fatalf("cancel %s: %v", phase, err)
		}
	}
	path := filepath.Join(q.Path, a.Files[2].Path)
	writeSample(t, path)
	if _, err := a.extend(t.Context(), q, []string{"engine", "bid"}, m, ignoreUpdate); !errors.Is(err, componentConflict) {
		t.Fatalf("conflict: %v", err)
	}
	kept(t, path)
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	_, err := a.extend(t.Context(), q, []string{"engine", "bid"}, m, func(p progress) {
		if p.Phase == "commit" {
			writeSample(t, path)
		}
	})
	if !errors.Is(err, changed) {
		t.Fatalf("rolled-back change: %v", err)
	}
	kept(t, path)
	if _, err = os.Stat(filepath.Join(q.Path, a.Files[1].Path)); !os.IsNotExist(err) {
		t.Fatal("new engine file survived rollback")
	}
	now, err := a.installed(q.Path)
	if err != nil || !maps.Equal(now.Selected, q.Selected) {
		t.Fatal("old receipt changed")
	}
	entries, err := os.ReadDir(q.Path)
	if err != nil || len(entries) != 2 {
		t.Fatalf("staging left behind: %v", entries)
	}
}

func TestExtendRequiresReview(t *testing.T) {
	a, m, q := baseEditor(t)
	c := session(a, m)
	if _, err := c.maintenance(m.defaults(), false, "games"); !errors.Is(err, badChoice) {
		t.Fatal("extended without checking")
	}
	writeSample(t, filepath.Join(q.Path, a.Files[0].Path))
	state, err := a.extend(t.Context(), q, []string{"games"}, m, ignoreUpdate)
	if !errors.Is(err, invalidFiles) || state.Failed != 1 {
		t.Fatal("extended a broken installation")
	}
	if err := os.Mkdir(filepath.Join(q.Path, maintenanceLock), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := a.extend(t.Context(), q, []string{"games"}, m, ignoreUpdate); !errors.Is(err, inflight) {
		t.Fatal("ignored repair lock")
	}
}
