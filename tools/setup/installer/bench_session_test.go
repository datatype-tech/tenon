package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"
)

func benchCall(c *controller, action, body string) (benchReport, error) {
	d := json.NewDecoder(strings.NewReader(body))
	d.DisallowUnknownFields()
	result, err := c.request(action, d)
	if err != nil {
		return benchReport{}, err
	}
	return result.(benchReport), nil
}

/** Use a real subprocess so both slot ownership and cleanup are exercised. */
func TestBenchmarkSession(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("POSIX fixture")
	}
	root := t.TempDir()
	file := filepath.Join(root, "Games", "Meridian", "game")
	if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
		t.Fatal(err)
	}
	shell := `#!/bin/sh
pwd > "$0.cwd"
printf '%s\n' "$@" > "$0.args"
exec sleep 20
`
	if err := os.WriteFile(file, []byte(shell), 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("TENON_NGX_MODULE_PATH", "")
	t.Setenv("TENON_GAME_HOME", filepath.Join(root, "private"))
	c := session(nil, machine{})
	c.installed = root
	b := benchRequest{Game: "meridian", Language: "zh", Height: 540}
	const valid = `{"game":"meridian","language":"zh","height":540}`
	if _, err := benchCall(c, "benchmark", valid); err == nil {
		t.Fatal("benchmark in setup")
	}
	c.library = true
	for _, data := range []string{valid + "{}", strings.Replace(valid, "540", "550", 1),
		strings.Replace(valid, "meridian", "../Meridian", 1), strings.Replace(valid, "zh", "jp", 1),
		strings.Replace(valid, "540", `540,"args":"--save-dir"`, 1)} {
		if _, err := benchCall(c, "benchmark", data); err == nil {
			t.Fatal("accepted", data)
		}
	}
	b.Device = samplePlan()
	if _, err := c.startBenchmark(b); err == nil {
		t.Fatal("unchecked plan")
	}
	t.Setenv("TENON_NGX_MODULE_PATH", file)
	if _, err := c.startBenchmark(b); err == nil {
		t.Fatal("unchecked adapter")
	}
	c.tested = map[deviceKey]*deviceResult{{b.Game, *b.Device}: {Status: "ready"}}
	b.Height = 720
	if _, err := c.startBenchmark(b); err == nil {
		t.Fatal("wrong comparison size")
	}
	c.players = gameStates{"relay": "running"}
	if _, err := benchCall(c, "benchmark", valid); !errors.Is(err, inflight) {
		t.Fatal(err)
	}
	delete(c.players, "relay")
	first, err := benchCall(c, "benchmark", valid)
	if err != nil || first.Phase != "native" || first.ID == 0 {
		t.Fatal(first, err)
	}
	waitFor := func(done func() bool) {
		t.Helper()
		for i := 0; i < 500; i++ {
			if done() {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatal("timed out waiting for benchmark")
	}
	waitFor(func() bool {
		raw, _ := os.ReadFile(file + ".args")
		return strings.Contains(string(raw), "--save-dir\n.\n--trace\nrun.json\n") &&
			strings.Contains(string(raw), "--rays\nnative\n--aa\noff\n")
	})
	if _, err := benchCall(c, "benchmark", valid); !errors.Is(err, inflight) {
		t.Fatal("second run", err)
	}
	if _, err := c.playGame("relay", "en"); !errors.Is(err, inflight) {
		t.Fatal("overlapping play", err)
	}
	if _, err := c.probeGame("meridian", samplePlan(), false); !errors.Is(err, inflight) {
		t.Fatal("overlapping probe", err)
	}
	if _, err := c.libraryRequest("stop-check", json.NewDecoder(strings.NewReader("{}"))); err != nil {
		t.Fatal(err)
	}
	stop := func(id uint64) error {
		_, err := benchCall(c, "benchmark-stop", `{"id":`+strconv.FormatUint(id, 10)+"}")
		return err
	}
	if stop(first.ID+1) == nil || stop(0) == nil {
		t.Fatal("stale cancellation")
	}
	now, err := benchCall(c, "benchmark-status", "{}")
	if err != nil || now.Phase != "native" || now.ID != first.ID {
		t.Fatal(now, err)
	}
	waitStopped := func() {
		waitFor(func() bool {
			r, err := benchCall(c, "benchmark-status", "{}")
			return err == nil && r.Phase == "stopped" && r.Native == nil
		})
	}
	if err := stop(first.ID); err != nil {
		t.Fatal(err)
	}
	waitStopped()
	data, err := os.ReadFile(file + ".cwd")
	if err != nil || len(data) == 0 {
		t.Fatal(err)
	}
	if _, err := os.Stat(strings.TrimSpace(string(data))); !os.IsNotExist(err) {
		t.Fatal("temporary directory left behind", err)
	}
	if _, err := os.Stat(os.Getenv("TENON_GAME_HOME")); !os.IsNotExist(err) {
		t.Fatal("accessed player data", err)
	}
	b.Height = 540
	second, err := c.startBenchmark(b)
	if err != nil || second.ID <= first.ID || stop(first.ID) == nil || stop(second.ID) != nil {
		t.Fatal("restart failed", second, err)
	}
	waitStopped()
}
