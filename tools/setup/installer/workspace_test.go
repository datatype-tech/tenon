package main

import (
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"testing"
)

func TestWorkspaceAnnouncement(t *testing.T) {
	valid := "http://127.0.0.1:42005/"
	if projectURL("Tenon projects   "+valid+"\r\n") != valid {
		t.Fatal("valid announcement")
	}
	for _, line := range []string{"", "Tenon editor " + valid, "Tenon projects " + valid + "query",
		"Tenon projects http://127.0.0.1:/", "Tenon projects http://127.0.0.1:0/",
		"Tenon projects http://127.0.0.1:65536/", "Tenon projects https://example.org/",
		"Tenon projects http://127.0.0.1:0080/", "Tenon projects " + valid + " extra"} {
		if projectURL(line) != "" {
			t.Errorf("unexpected announcement %q", line)
		}
	}
}

/** Component selection and verified-only sessions must not open the SDK. */
func TestWorkspaceSelection(t *testing.T) {
	a, m, o := testKit(t, nil)
	c := session(a, m)
	if _, err := c.projects("zh"); err != badChoice {
		t.Fatal(err)
	}
	o.Engine, o.Bid = false, "skip"
	if err := a.install(t.Context(), m, o, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	c.installed, c.chosen = o.Path, o
	if _, err := c.projects("zh"); err != badChoice {
		t.Fatal(err)
	}
	c.chosen.Engine = true
	if _, err := c.projects("en"); err != badPath {
		t.Fatal(err)
	}
	if _, err := c.projects("unsupported"); err != badChoice {
		t.Fatal(err)
	}
	writeSample(t, filepath.Join(o.Path, "tenon"))
	cmd, err := workspaceCommand(o.Path, "en")
	if err != nil {
		t.Fatal(err)
	}
	want := []string{filepath.Join(o.Path, "tenon"), "editor", "--desktop", "--no-open", "--lang", "en"}
	if runtime.GOOS == "windows" {
		want = append([]string{"wsl.exe", "--cd", o.Path, "--exec", "/bin/sh", "./tenon"}, want[1:]...)
	}
	if cmd.Dir != o.Path || !slices.Equal(cmd.Args, want) {
		t.Fatalf("workspace command %v", cmd.Args)
	}
	c.work.url = "http://127.0.0.1:4211/"
	if url, err := c.work.open(exec.Command("unavailable")); err != nil || url != c.work.url {
		t.Fatal("workspace started twice", err)
	}
}
