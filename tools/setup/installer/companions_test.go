package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

/** The companion has a random private path. Preserve that path when reopening the builder. */
func TestBuilderAnnouncement(t *testing.T) {
	url := "http://127.0.0.1:41017/" + strings.Repeat("AB2C", 6) + "Z7/"
	if builderURL(url+"\r\n") != url {
		t.Fatal("missing builder URL")
	}
	for _, line := range []string{"", "Tenon " + url, url + "?lang=en", strings.Replace(url, "41017", "0", 1),
		strings.Replace(url, "41017", "80000", 1), strings.Replace(url, "41017", "041017", 1),
		strings.Replace(url, "127.0.0.1", "localhost", 1), strings.Replace(url, "Z7/", ".x/", 1),
		url[:len(url)-1], url + "other/", strings.Replace(url, "AB2C", "", 1)} {
		if builderURL(line) != "" {
			t.Fatal(line)
		}
	}
}

/** Check the same package digest before every launch without touching any project files. */
func TestBuilderReplacement(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "Tools")
	name := "TenonDLSS"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	file := filepath.Join(dir, name)
	content := []byte("placeholder")
	expected := checksum(content)
	if _, err := builderProgram(root, expected); !errors.Is(err, badPath) {
		t.Fatal(err)
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, content, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := builderProgram(root, ""); !errors.Is(err, badPath) {
		t.Fatal(err)
	}
	if path, err := builderProgram(root, expected); err != nil || path != file {
		t.Fatal(path, err)
	}
	if err := os.WriteFile(file, []byte("replacement"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := builderProgram(root, expected); !errors.Is(err, damaged) {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" {
		other := filepath.Join(root, "other")
		if err := os.Rename(dir, other); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(other, dir); err != nil {
			t.Fatal(err)
		}
		if _, err := builderProgram(root, expected); !errors.Is(err, badPath) {
			t.Fatal(err)
		}
	}
}
