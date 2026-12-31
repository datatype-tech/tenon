package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

/** Install an earlier release with one new, one retired and one replaced file at the same version. */
func olderInstall(t *testing.T) (*archive, machine, options, *transition) {
	t.Helper()
	a, m, o := testKit(t, nil)
	o.Bid, o.Engine, o.Games = "install", true, true
	if err := a.install(t.Context(), m, o, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	prior := a.index
	prior.Files = append([]entry(nil), a.Files...)
	e := &prior.Files[0]
	content := []byte("Previous editor")
	e.Bytes, e.SHA256 = int64(len(content)), checksum(content)
	if err := os.WriteFile(filepath.Join(o.Path, e.Path), content, 0644); err != nil {
		t.Fatal(err)
	}
	g := &prior.Files[3]
	was := g.Path
	g.Path = "Test Suite/previous"
	if err := os.Rename(filepath.Join(o.Path, was), filepath.Join(o.Path, g.Path)); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(prior)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(o.Path, receiptName), raw, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = a.upgradePlan(o.Path); !errors.Is(err, otherBuild) {
		t.Fatal("trusted an unknown receipt")
	}
	a.previous[checksum(raw)] = "abc12345fedc"
	p, err := a.upgradePlan(o.Path)
	if err != nil {
		t.Fatal(err)
	}
	return a, m, o, p
}

func originalStillWorks(t *testing.T, p *transition) {
	t.Helper()
	q, err := p.previous.installed(p.origin.Path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = p.previous.verify(t.Context(), q, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	for _, pattern := range []string{".tenon-ready-*", "Tenon-Recovery-*", maintenanceLock} {
		if files, _ := filepath.Glob(filepath.Join(q.Path, pattern)); len(files) > 0 {
			t.Fatal(files)
		}
	}
}

func TestUpgradeThroughController(t *testing.T) {
	a, m, o, p := olderInstall(t)
	q := a.preview(o, m)
	if q.Upgrade == nil || q.Verify || q.Error != "" || *q.Upgrade != p.info {
		t.Fatal(q)
	}
	if p.info.Added != 1 || p.info.Retired != 1 || p.info.Replaced != 1 || p.info.Kept != 2 {
		t.Fatal(p.info)
	}
	personal := filepath.Join(o.Path, "Notes.bid")
	writeSample(t, personal)
	unchanged := filepath.Join(o.Path, a.Files[1].Path)
	before, err := os.Stat(unchanged)
	if err != nil {
		t.Fatal(err)
	}
	c := session(a, m)
	if _, err = c.transition(o, true); !errors.Is(err, badChoice) {
		t.Fatal("missing review accepted")
	}
	for _, apply := range []bool{false, true} {
		if _, err = c.transition(o, apply); err != nil {
			t.Fatal(err)
		}
		for end := time.Now().Add(10 * time.Second); time.Now().Before(end); {
			c.Lock()
			idle := c.cancel == nil
			c.Unlock()
			if idle {
				break
			}
			time.Sleep(time.Millisecond)
		}
		got := c.status()
		if !apply {
			if got.Phase != "upgradeReady" || got.Checked != 4 {
				t.Fatal(got)
			}
			originalStillWorks(t, p)
			continue
		}
		if got.Phase != "upgraded" || got.Checked != 4 || !got.Selected["bid"] {
			t.Fatal(got)
		}
		raw, err := os.ReadFile(filepath.Join(got.Backup, receiptName))
		if err != nil || checksum(raw) != p.info.token {
			t.Fatal("missing prior receipt", err)
		}
		if _, err := os.Stat(filepath.Join(o.Path, p.retired[0].Path)); !os.IsNotExist(err) {
			t.Fatal(err)
		}
	}
	after, err := os.Stat(unchanged)
	if err != nil || !os.SameFile(before, after) {
		t.Fatal("replaced a retained file")
	}
	kept(t, personal)
	if _, err = a.installed(o.Path); err != nil {
		t.Fatal(err)
	}
	if _, err = c.transition(o, true); !errors.Is(err, badChoice) {
		t.Fatal("reused a previous approval")
	}
}

func TestUpgradeRejectsLocalChanges(t *testing.T) {
	a, m, o, p := olderInstall(t)
	path := filepath.Join(o.Path, p.changed[0].Path)
	writeSample(t, path)
	for _, publish := range []bool{false, true} {
		res, err := a.upgrade(t.Context(), p, m, publish, ignoreUpdate)
		if !errors.Is(err, modifiedBuild) || res.First != p.changed[0].Path {
			t.Fatal(res, err)
		}
		kept(t, path)
	}
}

func TestUpgradeRollback(t *testing.T) {
	for _, event := range []string{"upgradeCheck", "updating", "commit", "occupied", "late", "lock"} {
		t.Run(event, func(t *testing.T) {
			a, m, o, p := olderInstall(t)
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			name := filepath.Join(o.Path, p.newPaths[0])
			lock := filepath.Join(o.Path, maintenanceLock)
			expected := stopped
			switch event {
			case "occupied":
				writeSample(t, name)
				expected = componentConflict
			case "late":
				expected = changed
			case "lock":
				if err := os.Mkdir(lock, 0700); err != nil {
					t.Fatal(err)
				}
				expected = inflight
			}
			_, err := a.upgrade(ctx, p, m, true, func(s progress) {
				if s.Phase == event {
					cancel()
				}
				if s.Phase == "commit" && event == "late" {
					writeSample(t, name)
				}
			})
			if !errors.Is(err, expected) {
				t.Fatal(err)
			}
			if event == "occupied" || event == "late" {
				kept(t, name)
			}
			if event == "lock" {
				if err = os.Remove(lock); err != nil {
					t.Fatal(err)
				}
			}
			originalStillWorks(t, p)
		})
	}
}
