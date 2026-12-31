package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestRuntimeSession(t *testing.T) {
	t.Setenv("TENON_NGX_RUNTIME_DIR", "parent-runtime")
	t.Setenv("TENON_NGX_MODULE_PATH", "parent-module")
	c := session(nil, machine{})
	c.library = true
	dir := t.TempDir()
	c.installed = dir
	adapter, data := adapterFixture(t, dir)
	feature := runtimeFixture(t, dir, "dlss", data[:512])
	for _, code := range []string{"dlssd", "dlssg"} {
		runtimeFixture(t, dir, code, data[:512])
	}
	if r := c.adapterStatus(); r.Runtime.Source != "environment" || r.Source != "environment" {
		t.Fatal(r)
	}
	selectFile := func(action, file, outcome string) adapterReport {
		t.Helper()
		pick := func(language string) (string, string) { return file, outcome }
		if r, err := c.adapterAction(action, "en", pick); err != nil || !r.Picking {
			t.Fatal(r, err)
		}
		for end := time.Now().Add(3 * time.Second); time.Now().Before(end); {
			if r := c.adapterStatus(); !r.Picking {
				return r
			}
			time.Sleep(time.Millisecond)
		}
		t.Fatal("picker did not return")
		return adapterReport{}
	}
	key := deviceKey{"meridian", libraryPreset()}
	setChecked := func() {
		c.tested = map[deviceKey]*deviceResult{key: {Status: "ready"}}
	}
	setChecked()
	r := selectFile("runtime-pick", feature, "")
	if r.Revision != 1 || r.Runtime.Source != "session" || len(r.Runtime.Files) != 3 || c.tested != nil {
		t.Fatal(r)
	}
	r = selectFile("adapter-pick", adapter, "")
	if r.Revision != 2 || r.Source != "session" || len(r.Runtime.Files) != 3 || !c.adapterReady("") {
		t.Fatal(r)
	}
	out, _ := json.Marshal(r)
	for _, secret := range []string{filepath.Base(dir), "parent-runtime", "parent-module"} {
		if bytes.Contains(out, []byte(secret)) {
			t.Fatal(string(out))
		}
	}
	setChecked()
	for _, failure := range []string{"invalid-runtime", "cancelled", "unavailable-runtime"} {
		status := strings.TrimSuffix(failure, "-runtime")
		if status == "invalid" {
			status = ""
		}
		s := selectFile("runtime-pick", adapter, status)
		if s.Outcome != failure || s.Revision != 2 || s.Hash != r.Hash || c.tested[key] == nil || !c.adapterReady("") {
			t.Fatal(s)
		}
	}
	info, err := os.Stat(feature)
	if err != nil {
		t.Fatal(err)
	}
	data[511]++
	runtimeFixture(t, dir, "dlss", data[:512])
	if err = os.Chtimes(feature, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if c.adapterReady("") || !c.adapterStatus().Runtime.Changed || c.tested != nil {
		t.Fatal("content change missed")
	}
	r, err = c.adapterAction("adapter-reset", "zh", nil)
	if err != nil || r.Revision != 3 || !r.Runtime.Changed || r.Source != "environment" {
		t.Fatal(r, err)
	}
	r = selectFile("runtime-pick", feature, "")
	if r.Revision != 4 || r.Runtime.Changed || r.Runtime.Files[0].Hash == "" {
		t.Fatal(r)
	}
	setChecked()
	if err = os.Remove(feature); err != nil {
		t.Fatal(err)
	}
	if !c.adapterStatus().Runtime.Changed || c.tested != nil {
		t.Fatal("missing runtime ignored")
	}
	selectFile("adapter-pick", adapter, "")
	r, err = c.adapterAction("runtime-reset", "zh", nil)
	if err != nil || r.Runtime.Source != "environment" || r.Hash == "" || !c.adapterReady("") {
		t.Fatal(r, err)
	}
}

func TestRuntimeRequest(t *testing.T) {
	c := session(nil, machine{})
	c.library = true
	for _, action := range []string{"runtime-pick", "runtime-reset"} {
		for _, body := range []string{
			`{"language":"zh","path":"custom.dll"}`, `{"language":"zh","game":"meridian"}`, `{"language":"en","device":{}}`,
		} {
			dec := json.NewDecoder(strings.NewReader(body))
			dec.DisallowUnknownFields()
			if _, err := c.request(action, dec); err == nil {
				t.Fatal(action, body)
			}
		}
		c.players = gameStates{"flux": "running"}
		if _, err := c.adapterAction(action, "zh", nil); err != inflight {
			t.Fatal(action, err)
		}
		c.players = nil
		c.module.picking = true
		if _, err := c.adapterAction(action, "en", nil); err != inflight {
			t.Fatal(action, err)
		}
		c.module.picking = false
	}
}
