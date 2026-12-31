package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestUninstallKeepsProjects(t *testing.T) {
	a, _, o, q := sampleRepair(t)
	for _, d := range []string{"Projects", "Tenon-Recovery-previous"} {
		if err := os.Mkdir(filepath.Join(o.Path, d), 0700); err != nil {
			t.Fatal(err)
		}
	}
	paths := []string{"Test Suite/Mine.bid", "Projects/Demo.bid", "Tenon-Recovery-previous/game"}
	for _, name := range paths {
		writeSample(t, filepath.Join(o.Path, name))
	}
	s, err := a.uninstall(t.Context(), q, ignoreUpdate)
	if err != nil || s.Phase != "uninstalled" || s.Removed != 4 || s.Reclaimed != q.Size ||
		s.Backup != "" || s.Selected != nil || s.Upgrade != nil {
		t.Fatal(s, err)
	}
	for _, name := range paths {
		kept(t, filepath.Join(o.Path, name))
	}
	for _, item := range a.Files {
		if _, err := os.Stat(filepath.Join(o.Path, item.Path)); !os.IsNotExist(err) {
			t.Fatal(item.Path, err)
		}
	}
	for _, name := range []string{receiptName, maintenanceLock} {
		if _, err := os.Lstat(filepath.Join(o.Path, name)); !os.IsNotExist(err) {
			t.Fatal(name, err)
		}
	}
	if _, err := a.uninstall(t.Context(), q, ignoreUpdate); !errors.Is(err, changed) {
		t.Fatal("accepted a stale review", err)
	}
}

func TestUninstallRequiresConfirmation(t *testing.T) {
	a, m, o, q := sampleRepair(t)
	c := session(a, m)
	remove := func(confirm bool, add []string) error {
		payload, err := json.Marshal(map[string]any{"path": o.Path, "confirm": confirm, "add": add})
		if err != nil {
			t.Fatal(err)
		}
		_, err = c.request("uninstall", json.NewDecoder(bytes.NewReader(payload)))
		return err
	}
	if !errors.Is(remove(true, nil), badChoice) {
		t.Fatal("accepted without review")
	}
	c.state = progress{Phase: "verified", Path: q.Path, Selected: q.Selected}
	if !errors.Is(remove(false, nil), badChoice) || !errors.Is(remove(true, []string{"games"}), badChoice) {
		t.Fatal("confirmation missing or ambiguous")
	}
	c.state.Selected = map[string]bool{"editor": true}
	if !errors.Is(remove(true, nil), badChoice) {
		t.Fatal("different component set")
	}
	if _, err := a.verify(t.Context(), q, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
}

/** Change a checked file without changing its size or timestamp. The second content
 * check should preserve the edit and roll the other files back into place.
 */
func TestUninstallRacedEdit(t *testing.T) {
	a, _, o, q := sampleRepair(t)
	target := filepath.Join(o.Path, a.Files[1].Path)
	info, err := os.Stat(target)
	if err != nil {
		t.Fatal(err)
	}
	edit := bytes.Repeat([]byte("x"), int(info.Size()))
	state, err := a.uninstall(t.Context(), q, func(s progress) {
		if s.Phase == "uninstalling" {
			if err := os.WriteFile(target, edit, 0644); err != nil {
				t.Fatal(err)
			}
			if err := os.Chtimes(target, info.ModTime(), info.ModTime()); err != nil {
				t.Fatal(err)
			}
		}
	})
	if !errors.Is(err, changed) || state.Backup != "" {
		t.Fatal(state, err)
	}
	if data, err := os.ReadFile(target); err != nil || !bytes.Equal(data, edit) {
		t.Fatal("lost edit", err)
	}
	if _, err := a.installed(q.Path); err != nil {
		t.Fatal("lost receipt", err)
	}
	report, err := a.verify(t.Context(), q, ignoreUpdate)
	if !errors.Is(err, invalidFiles) || report.Failed != 1 {
		t.Fatal(report, err)
	}
	if _, err := a.uninstall(t.Context(), q, ignoreUpdate); !errors.Is(err, modifiedBuild) {
		t.Fatal(err)
	}
}

func TestUninstallCancellationAndBusy(t *testing.T) {
	a, _, o, q := sampleRepair(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	if _, err := a.uninstall(ctx, q, func(s progress) {
		if s.Phase == "rescan" {
			cancel()
		}
	}); !errors.Is(err, stopped) {
		t.Fatal("did not stop", err)
	}
	if err := os.Mkdir(filepath.Join(o.Path, maintenanceLock), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := a.uninstall(t.Context(), q, ignoreUpdate); !errors.Is(err, inflight) {
		t.Fatal(err)
	}
	if _, err := a.verify(t.Context(), q, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
}
