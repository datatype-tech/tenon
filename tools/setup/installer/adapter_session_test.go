package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

/** Use inert container headers. The symbol crosses an input block boundary. */
func adapterFixture(t *testing.T, dir string) (string, []byte) {
	t.Helper()
	name := "适配器 01.so"
	data := make([]byte, (64<<10)+64)
	if runtime.GOOS == "windows" {
		name = "适配器 01.dll"
		copy(data, "MZ")
		binary.LittleEndian.PutUint32(data[60:], 128)
		copy(data[128:], "PE\x00\x00\x64\x86")
		copy(data[150:], "\x00\x20\x0b\x02")
	} else {
		copy(data, "\x7fELF\x02\x01")
		copy(data[16:], "\x03\x00\x3e\x00")
	}
	copy(data[(64<<10)-4:], "tenon_ngx_live\x00")
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	return path, data
}

func TestIdentifyAdapter(t *testing.T) {
	file, data := adapterFixture(t, t.TempDir())
	a, ok := identifyAdapter(file)
	if !ok || a.path != file || a.hash != sha256.Sum256(data) {
		t.Fatal(a)
	}
	for _, path := range []string{filepath.Base(file), file + ".txt", filepath.Dir(file), file + "\n"} {
		if _, ok := identifyAdapter(path); ok {
			t.Fatal(path)
		}
	}
	if alias := filepath.Join(filepath.Dir(file), "other"+filepath.Ext(file)); os.Symlink(file, alias) == nil {
		if _, ok := identifyAdapter(alias); ok {
			t.Fatal(alias)
		}
	}
	for _, offset := range []int{0, (64 << 10) + 1, len(data) - 1} {
		copy := bytes.Clone(data)
		copy[offset] ^= 1
		if err := os.WriteFile(file, copy, 0600); err != nil {
			t.Fatal(err)
		}
		_, ok := identifyAdapter(file)
		if ok != (offset == len(data)-1) || a.state("") != "invalid" {
			t.Fatal(offset, ok)
		}
	}
}

/** Keep callbacks asynchronous. Changing or clearing the module revokes previous tests. */
func TestAdapterSession(t *testing.T) {
	t.Setenv("TENON_NGX_MODULE_PATH", "")
	c := session(nil, machine{})
	c.library = true
	c.installed = t.TempDir()
	file, data := adapterFixture(t, c.installed)
	dir := filepath.Join(c.installed, "Games", "Meridian")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	player := "game"
	if runtime.GOOS == "windows" {
		player += ".exe"
	}
	if err := os.WriteFile(filepath.Join(dir, player), nil, 0700); err != nil {
		t.Fatal(err)
	}
	plan := libraryPreset()
	key := deviceKey{"meridian", plan}
	c.tested = map[deviceKey]*deviceResult{key: {Status: "ready"}}
	gate := make(chan struct{})
	pick := func(language string) (string, string) {
		<-gate
		if language != "zh" {
			return "", "invalid"
		}
		return file, ""
	}
	report, err := c.adapterAction("adapter-pick", "zh", pick)
	if err != nil || !report.Picking {
		t.Fatal(report, err)
	}
	if _, err := c.adapterAction("adapter-reset", "zh", nil); err != inflight {
		t.Fatal(err)
	}
	if _, err := c.probeGame("meridian", &plan, false); err != inflight {
		t.Fatal(err)
	}
	if _, err := c.playGame("meridian", "en"); err != inflight {
		t.Fatal(err)
	}
	close(gate)
	wait := func() adapterReport {
		t.Helper()
		for end := time.Now().Add(3 * time.Second); time.Now().Before(end); {
			if r := c.adapterStatus(); !r.Picking {
				return r
			}
			time.Sleep(time.Millisecond)
		}
		t.Fatal("native picker did not return")
		return adapterReport{}
	}
	r := wait()
	if r.Games["meridian"] != "present" || r.File != filepath.Base(file) || len(r.Hash) != 64 ||
		r.Source != "session" || r.Revision != 1 || c.tested[key] != nil {
		t.Fatal(r)
	}
	encoded, _ := json.Marshal(r)
	if bytes.Contains(encoded, []byte(filepath.Base(c.installed))) {
		t.Fatal("directory exposed")
	}
	c.tested = map[deviceKey]*deviceResult{key: {Status: "ready"}}
	for _, reason := range []string{"cancelled", "invalid", "unavailable"} {
		picker := func(string) (string, string) { return "", reason }
		if _, err := c.adapterAction("adapter-pick", "en", picker); err != nil {
			t.Fatal(err)
		}
		if s := wait(); s.Outcome != reason || s.Hash != r.Hash || s.Revision != 1 || c.tested[key] == nil {
			t.Fatal(s)
		}
	}
	data[len(data)-1]++
	if err := os.WriteFile(file, data, 0600); err != nil {
		t.Fatal(err)
	}
	if s := c.adapterStatus(); s.Outcome != "changed" || c.tested[key] != nil || s.Games["meridian"] != "invalid" {
		t.Fatal(s)
	}
	s, err := c.adapterAction("adapter-reset", "zh", nil)
	if err != nil || s.Source != "automatic" || s.Hash != "" || s.Revision != 2 || s.Outcome != "" {
		t.Fatal(s, err)
	}
}

func TestAdapterRequests(t *testing.T) {
	c := session(nil, machine{})
	c.library = true
	for _, body := range []string{
		`{}`, `{"language":"de"}`, `{"language":"zh","path":"custom.dll"}`,
		`{"language":"en","game":"meridian"}`, `{"language":"en","device":{}}`,
	} {
		dec := json.NewDecoder(strings.NewReader(body))
		dec.DisallowUnknownFields()
		if _, err := c.request("adapter-status", dec); err == nil {
			t.Fatal(body)
		}
	}
	c.players = gameStates{"meridian": "running"}
	if _, err := c.adapterAction("adapter-pick", "zh", nil); err != inflight {
		t.Fatal(err)
	}
	c.library = false
	if _, err := c.adapterAction("adapter-status", "en", nil); err != badChoice {
		t.Fatal(err)
	}
}
