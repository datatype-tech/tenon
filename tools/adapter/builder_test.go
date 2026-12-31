package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

/** Simulate only the presence of inputs. No compiler or NVIDIA code is needed by this test. */
func inputs(t *testing.T) (toolchain, options) {
	t.Helper()
	old := version
	t.Cleanup(func() { version = old })
	version = "0.4.0"
	root := t.TempDir()
	o := options{SDK: filepath.Join(root, "本机 SDK"), Folder: filepath.Join(root, "模块 输出"),
		Project: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"}
	for missing(o.SDK) != "" {
		file := filepath.Join(o.SDK, missing(o.SDK))
		if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte("fixture"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	return toolchain{cc: "test compiler"}, o
}

/** Readiness is side-effect free. Never replace an existing adapter when two builds overlap. */
func TestPreflight(t *testing.T) {
	tools, o := inputs(t)
	if state := tools.check(o); state.Code != "ready" {
		t.Fatal(state)
	}
	if _, err := os.Stat(o.Folder); !os.IsNotExist(err) {
		t.Fatal("check created the destination")
	}
	if state := (toolchain{}).check(o); state.Code != "compiler" {
		t.Fatal(state)
	}
	for _, bad := range []string{"", "00000000-0000-0000-0000-000000000000", "unknown", o.Project + "\n"} {
		q := o
		q.Project = bad
		if state := tools.check(q); state.Code != "project" {
			t.Fatal(state)
		}
	}
	for _, path := range []string{"relative", "x\nnew", ""} {
		q := o
		q.Folder = path
		if state := tools.check(q); state.Code != "folder" {
			t.Fatal(state)
		}
	}
	if err := os.Mkdir(o.Folder, 0700); err != nil {
		t.Fatal(err)
	}
	dst := filepath.Join(o.Folder, filename)
	if err := os.WriteFile(dst, []byte("local"), 0600); err != nil {
		t.Fatal(err)
	}
	if state := tools.build(context.Background(), o); state.Code != "exists" {
		t.Fatal(state)
	}
	if data, err := os.ReadFile(dst); err != nil || string(data) != "local" {
		t.Fatal("existing module changed")
	}
	if validModule(dst) {
		t.Fatal("ordinary file accepted as an adapter")
	}
	if err := os.Remove(filepath.Join(o.SDK, archive)); err != nil {
		t.Fatal(err)
	}
	if state := tools.check(o); state.Code != "missing" || state.Detail != archive {
		t.Fatal(state)
	}
}

/** The compiler receives one literal SDK argument even when its directory contains spaces. */
func TestBuildPlan(t *testing.T) {
	tools, o := inputs(t)
	plan := tools.steps(o.SDK)
	if len(plan) != 3 {
		t.Fatal(plan)
	}
	wanted := []string{filepath.Join(o.SDK, "include"), filepath.Join(o.SDK, "include"), filepath.Join(o.SDK, archive)}
	for index, step := range plan {
		count := 0
		for _, arg := range step.args {
			if arg == wanted[index] {
				count++
			}
			if strings.Contains(arg, o.Project) {
				t.Fatal("project ID must not be a command argument")
			}
		}
		if count != 1 {
			t.Fatal(step)
		}
	}
	t.Setenv(projectEnv, o.Project)
	t.Setenv("CL", "local override")
	for _, entry := range environment() {
		if strings.HasPrefix(entry, projectEnv+"=") || strings.HasPrefix(entry, "CL=") {
			t.Fatal("unexpected inherited arguments")
		}
	}
}

/** Verify the window's request contract, language switch and single-operation rule. */
func TestSession(t *testing.T) {
	tools, o := inputs(t)
	a := app{machine: initial(tools, "zh"), tools: tools, quit: make(chan struct{}, 1)}
	const host = "127.0.0.1:36900"
	const base = "http://" + host
	handler := a.handler(host, "/window/")
	send := func(path, method, origin, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, base+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec
	}
	if response := send("/window/", http.MethodGet, "", ""); response.Code != 200 ||
		!strings.Contains(response.Body.String(), "Tenon") {
		t.Fatal(response.Code)
	}
	init := send("/window/api/init", "POST", base, "{}")
	var state machine
	if init.Code != 200 || json.Unmarshal(init.Body.Bytes(), &state) != nil || state.Language != "zh" {
		t.Fatal(init.Code)
	}
	for _, req := range []struct{ url, verb, origin, body string }{
		{"/window/api/init", "GET", base, ""},
		{"/window/api/build", "POST", "", "{}"},
		{"/window/api/init", "POST", base, "{}{}"},
		{"/window/api/init", "POST", base, `{"unused":true}`},
		{"/api/init", "POST", base, "{}"},
	} {
		if rec := send(req.url, req.verb, req.origin, req.body); rec.Code < 400 {
			t.Fatal("invalid request accepted")
		}
	}
	a.busy.Lock()
	if r := a.action(context.Background(), "build", request{options: o}); r.(result).Code != "busy" {
		t.Fatal(r)
	}
	a.busy.Unlock()
	if send("/window/api/stop", "POST", base, "{}").Code != 200 || len(a.quit) != 1 {
		t.Fatal("session did not close")
	}
}
