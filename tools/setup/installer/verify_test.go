package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func ignoreUpdate(progress) {}

/** A fresh session may check a valid receipt even when the default SDK choice has changed. */
func TestVerifyComponents(t *testing.T) {
	for _, sdk := range []string{"skip", "install"} {
		t.Run(sdk, func(t *testing.T) {
			a, m, o := testKit(t, nil)
			o.Games = false
			o.Bid = sdk
			size := o.estimate(m).Size
			if err := a.install(t.Context(), m, o, ignoreUpdate); err != nil {
				t.Fatal(err)
			}
			unlisted := filepath.Join(o.Path, "Personal")
			if err := os.WriteFile(unlisted, []byte("preserve"), 0600); err != nil {
				t.Fatal(err)
			}
			old := m.defaults()
			q := a.preview(old, m)
			if !q.Verify || q.Size != size || q.Selected["bid"] != (sdk == "install") || q.Selected["games"] {
				t.Fatalf("receipt estimate %+v", q)
			}
			if err := a.install(t.Context(), m, old, ignoreUpdate); problem(err) != "occupied" {
				t.Fatalf("overlapping installation returned %v", err)
			}
			c := session(a, m)
			if _, err := c.check(old); err != nil {
				t.Fatal(err)
			}
			deadline := time.Now().Add(5 * time.Second)
			for c.status().Phase == "verify" && time.Now().Before(deadline) {
				time.Sleep(time.Millisecond)
			}
			s := c.status()
			if s.Phase != "verified" || s.Current != size || s.Total != size || s.Failed != 0 || s.Checked < 2 {
				t.Fatalf("checked state %+v", s)
			}
			if _, err := c.application("editor"); !errors.Is(err, inflight) {
				t.Fatal("verification offered an application launch")
			}
			if data, err := os.ReadFile(unlisted); err != nil || string(data) != "preserve" {
				t.Fatal("unrelated file changed")
			}
		})
	}
}

func TestModifiedFiles(t *testing.T) {
	a, m, o := testKit(t, nil)
	if err := a.install(t.Context(), m, o, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	q := a.preview(o, m)
	first := filepath.Join(o.Path, a.Files[0].Path)
	if err := os.WriteFile(first, make([]byte, a.Files[0].Bytes), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(o.Path, a.Files[1].Path)); err != nil {
		t.Fatal(err)
	}
	report, err := a.verify(t.Context(), q, ignoreUpdate)
	if !errors.Is(err, invalidFiles) || report.Failed != 2 || report.First != a.Files[0].Path ||
		report.Checked != len(a.Files) || report.Total != report.Current {
		t.Fatalf("unexpected report %+v, %v", report, err)
	}
	if data, err := os.ReadFile(first); err != nil || data[0] != 0 {
		t.Fatal("checking modified a file")
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	if _, err = a.verify(ctx, q, func(progress) { cancel() }); !errors.Is(err, stopped) {
		t.Fatalf("cancel = %v", err)
	}
}

func TestReceiptMismatch(t *testing.T) {
	a, m, o := testKit(t, nil)
	if err := a.install(t.Context(), m, o, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	a.Files[0].SHA256 = checksum(nil)
	if q := a.preview(o, m); q.Verify || q.Error != "otherBuild" {
		t.Fatalf("wrong build recognized: %+v", q)
	}
	if err := os.WriteFile(filepath.Join(o.Path, receiptName), []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := a.installed(o.Path); !errors.Is(err, otherBuild) {
		t.Fatalf("incomplete manifest returned %v", err)
	}
}

func TestExecutableCheck(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX mode check")
	}
	a, m, o := testKit(t, func(i *index) { i.Files[0].Mode = 0755 })
	if err := a.install(t.Context(), m, o, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(filepath.Join(o.Path, a.Files[0].Path), 0644); err != nil {
		t.Fatal(err)
	}
	result, err := a.verify(t.Context(), a.preview(o, m), ignoreUpdate)
	if !errors.Is(err, invalidFiles) || result.Failed != 1 {
		t.Fatalf("lost executable mode returned %v", err)
	}
}
