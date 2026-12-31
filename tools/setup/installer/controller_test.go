package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestController(t *testing.T) {
	a, m, o := testKit(t, nil)
	o.Games = false
	c := session(a, m)
	if _, err := c.application("editor"); !errors.Is(err, inflight) {
		t.Fatal("no installed editor")
	}
	if _, err := c.begin(o); err != nil {
		t.Fatal(err)
	}
	if _, err := c.begin(o); !errors.Is(err, inflight) {
		t.Fatal("started twice")
	}
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); {
		if c.status().Phase == "done" {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if c.status().Phase != "done" {
		t.Fatalf("install status %+v", c.status())
	}
	info, err := c.request("init", json.NewDecoder(strings.NewReader("{}")))
	if err != nil || info.(map[string]any)["options"].(options).Games {
		t.Fatal("lost selection on reload")
	}
	if _, err := c.application("meridian"); !errors.Is(err, badChoice) {
		t.Fatal("launched an unselected component")
	}
	if _, err := c.application("editor"); !errors.Is(err, badPath) {
		t.Fatal("editor is not in this test package")
	}
}

func TestLaunchList(t *testing.T) {
	_, m, o := testKit(t, nil)
	c := session(nil, m)
	c.installed = o.Path
	if _, err := c.application("other"); !errors.Is(err, badChoice) {
		t.Fatal("unexpected launcher")
	}
	game := "game"
	if runtime.GOOS == "windows" {
		game += ".exe"
	}
	for name, rel := range map[string]string{
		"editor": editorFile, "meridian": "Games/Meridian/" + game,
		"crossing": "Games/Ember Crossing/" + game, "voyage": "Games/Voyage/" + game,
	} {
		target := filepath.Join(o.Path, rel)
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(target, []byte("test"), 0600); err != nil {
			t.Fatal(err)
		}
		if path, err := c.application(name); err != nil || path != target {
			t.Errorf("unexpected path %s", path)
		}
		if err := c.action(name, "other"); !errors.Is(err, badChoice) {
			t.Fatalf("invalid language reached %s", name)
		}
	}
}

/** Capture the actual arguments passed by the installation completion screen. */
func TestLaunchLanguage(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("uses a POSIX launcher")
	}
	dataRoot := filepath.Join(t.TempDir(), "本地 资料")
	t.Setenv("XDG_DATA_HOME", dataRoot)
	t.Setenv("TENON_GAME_HOME", "")
	for _, lang := range []string{"zh", "en"} {
		_, m, o := testKit(t, nil)
		c := session(nil, m)
		c.installed = o.Path
		for name, rel := range map[string]string{"editor": editorFile, "crossing": "Games/Ember Crossing/game"} {
			target := filepath.Join(o.Path, rel)
			if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
				t.Fatal(err)
			}
			const program = "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"$0.out\"\npwd > \"$0.dir\"\n"
			if err := os.WriteFile(target, []byte(program), 0700); err != nil {
				t.Fatal(err)
			}
			input := strings.NewReader(`{"language":"` + lang + `"}`)
			if _, err := c.request(name, json.NewDecoder(input)); err != nil {
				t.Fatal(err)
			}
			expected := "--lang\n" + lang + "\n"
			if name == "crossing" {
				expected += "--save-dir\n.\n"
			}
			for deadline := time.Now().Add(5 * time.Second); ; {
				data, _ := os.ReadFile(target + ".out")
				directory, _ := os.ReadFile(target + ".dir")
				want := filepath.Join(dataRoot, "Tenon", "Games", "crossing") + "\n"
				if string(data) == expected && (name == "editor" || string(directory) == want) {
					break
				}
				if time.Now().After(deadline) {
					t.Fatalf("received %q from %s", data, name)
				}
				time.Sleep(10 * time.Millisecond)
			}
		}
	}
}

/** Exercise the loopback window contract without starting an actual browser. */
func TestWindow(t *testing.T) {
	_, m, _ := testKit(t, nil)
	app := session(nil, m).handler("127.0.0.1:9876", "/instance/")
	const url = "http://127.0.0.1:9876"
	for _, test := range []struct {
		method, path, body string
		status             int
	}{
		{"GET", "/instance/", "", 200},
		{"GET", "/instance/setup.js", "", 200},
		{"GET", "/instance/api/status", "", 403},
		{"POST", "/instance/api/init", "{}", 200},
		{"POST", "/instance/api/quote", "{} {}", 400},
		{"POST", "/instance/api/status", "{}", 200},
		{"POST", "/instance/api/unknown", "{}", 400},
	} {
		r := httptest.NewRequest(test.method, url+test.path, strings.NewReader(test.body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", url)
		reply := httptest.NewRecorder()
		app.ServeHTTP(reply, r)
		if reply.Code != test.status || reply.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("unexpected response %s %s: %d", test.method, test.path, reply.Code)
		}
		if test.path == "/instance/api/status" && test.method == "POST" && reply.Code == http.StatusOK &&
			!strings.Contains(reply.Body.String(), "setup") {
			t.Fatal("missing initial state")
		}
	}
}
