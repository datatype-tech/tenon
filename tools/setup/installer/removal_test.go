package main

import (
	"bytes"
	"context"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"testing"
)

func TestRemoveComponents(t *testing.T) {
	a, m, o, q := sampleRepair(t)
	before, err := os.ReadFile(filepath.Join(o.Path, receiptName))
	if err != nil || len(q.Selected) != 4 {
		t.Fatal(err, q.Selected)
	}
	keep := filepath.Join(o.Path, "Test Suite", "My Level.bid")
	writeSample(t, keep)
	requested := []string{"bid", "engine"}
	s, err := a.removeGroups(t.Context(), q, requested, ignoreUpdate)
	if err != nil || s.Phase != "removed" || s.Removed != 2 || s.Checked != 2 || s.Backup == "" ||
		s.RecoveryBytes != a.Files[1].Bytes+a.Files[2].Bytes || s.Upgrade != nil {
		t.Fatalf("%+v %v", s, err)
	}
	kept(t, keep)
	if raw, err := os.ReadFile(filepath.Join(s.Backup, receiptName)); err != nil || !bytes.Equal(raw, before) {
		t.Fatal("recovery receipt differs", err)
	}
	for _, e := range a.Files[1:3] {
		if _, err := os.Lstat(filepath.Join(o.Path, e.Path)); !os.IsNotExist(err) {
			t.Fatal("active copy still exists")
		}
		if b, err := os.ReadFile(filepath.Join(s.Backup, e.Path)); err != nil || checksum(b) != e.SHA256 {
			t.Fatal("no recoverable copy", err)
		}
	}
	if _, err := a.removeGroups(t.Context(), q, requested, ignoreUpdate); !errors.Is(err, changed) {
		t.Fatal("accepted stale receipt")
	}
	now, err := a.installed(o.Path)
	if err != nil || !maps.Equal(now.Selected, map[string]bool{"editor": true, "games": true}) {
		t.Fatal(err, now.Selected)
	}
	if _, err = a.extend(t.Context(), now, requested, m, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	if raw, err := os.ReadFile(filepath.Join(o.Path, receiptName)); err != nil || !bytes.Equal(raw, before) {
		t.Fatal("round trip changed receipt")
	}
	kept(t, keep)
}

func TestRemoveValidation(t *testing.T) {
	a, m, o, q := sampleRepair(t)
	for _, groups := range [][]string{nil, {"editor"}, {"bid", "bid"}, {"games", "games"}, {"engine"}, {"other"}} {
		if _, err := a.removeGroups(t.Context(), q, groups, ignoreUpdate); !errors.Is(err, badChoice) {
			t.Fatalf("accepted groups %q", groups)
		}
	}
	c := session(a, m)
	if _, err := c.maintain(o, false, true, []string{"games"}); !errors.Is(err, badChoice) {
		t.Fatal("removed without explicit review")
	}
	ctx, stop := context.WithCancel(t.Context())
	stop()
	if _, err := a.removeGroups(ctx, q, []string{"games"}, ignoreUpdate); !errors.Is(err, stopped) {
		t.Fatal("ignored cancellation", err)
	}
	name := filepath.Join(o.Path, a.Files[3].Path)
	writeSample(t, name)
	if _, err := a.removeGroups(t.Context(), q, []string{"games"}, ignoreUpdate); !errors.Is(err, modifiedBuild) {
		t.Fatal("removed modified files", err)
	}
	kept(t, name)
	if err := os.Mkdir(filepath.Join(o.Path, maintenanceLock), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := a.removeGroups(t.Context(), q, []string{"bid"}, ignoreUpdate); !errors.Is(err, inflight) {
		t.Fatal("ignored maintenance lock")
	}
}

/** Edit a later component as the first replacement is about to move. Earlier moves must roll back. */
func TestRemoveConcurrentEdit(t *testing.T) {
	a, _, o, q := sampleRepair(t)
	name := filepath.Join(o.Path, a.Files[3].Path)
	state, err := a.removeGroups(t.Context(), q, []string{"bid", "games"}, func(s progress) {
		if s.Phase == "commit" {
			writeSample(t, name)
		}
	})
	if !errors.Is(err, changed) || state.Backup != "" {
		t.Fatalf("%+v %v", state, err)
	}
	kept(t, name)
	if data, err := os.ReadFile(filepath.Join(o.Path, a.Files[2].Path)); err != nil || checksum(data) != a.Files[2].SHA256 {
		t.Fatal("lost previous component", err)
	}
	if now, err := a.installed(o.Path); err != nil || !maps.Equal(now.Selected, q.Selected) {
		t.Fatal("receipt was replaced", err)
	}
}
