package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func libraryPreset() devicePlan {
	return devicePlan{Mode: "quality", Height: 720, Frames: "off", Model: "default"}
}

func TestDeviceOptions(t *testing.T) {
	plan := libraryPreset()
	if _, err := plan.arguments(); err != nil {
		t.Fatal(err)
	}
	for _, edit := range []func(*devicePlan){
		func(p *devicePlan) { p.Mode = "--help" },
		func(p *devicePlan) { p.Reflex = "auto --renderer cpu" },
		func(p *devicePlan) { p.Height = 721 },
		func(p *devicePlan) { p.Frames = "7x" },
		func(p *devicePlan) { p.Model = "JKLM" },
		func(p *devicePlan) { p.Rays = true; p.Model = "M" },
		func(p *devicePlan) { p.Model = "D" },
		func(p *devicePlan) { p.Target = -1 },
		func(p *devicePlan) { p.Refresh = 144 },
		func(p *devicePlan) { p.Frames = "2x"; p.Refresh = 120 },
		func(p *devicePlan) { p.Frames = "auto"; p.Refresh = 1001 },
		func(p *devicePlan) { p.Frames = "auto"; p.Refresh = -1 },
		func(p *devicePlan) { p.Target = 120; p.Mode = "dlaa" },
	} {
		q := plan
		edit(&q)
		if _, err := q.arguments(); err == nil {
			t.Fatal(q)
		}
	}
	c := session(nil, machine{})
	c.library = true
	for _, payload := range []string{
		`{"game":"meridian","language":"en","device":{"path":"/tmp/foo"}}`,
		`{"game":"meridian","language":"zh","device":null}`,
		`{"game":"meridian","language":"zh","device":{"height":540.5}}`,
	} {
		if _, err := c.request("probe", json.NewDecoder(strings.NewReader(payload))); err == nil {
			t.Fatal(payload)
		}
	}
}

/** A user override always wins, even if a sibling would pass discovery. */
func TestAdapterState(t *testing.T) {
	base := t.TempDir()
	game := filepath.Join(base, "game")
	name := "libtenon_ngx.so"
	if runtime.GOOS == "windows" {
		name = "tenon_ngx.dll"
	}
	check := func(path, want string) {
		t.Helper()
		t.Setenv("TENON_NGX_MODULE_PATH", path)
		if got := adapterState(game); got != want {
			t.Errorf("%s: %s", path, got)
		}
	}
	check("", "")
	sibling := filepath.Join(base, name)
	if err := os.WriteFile(sibling, []byte("test"), 0600); err != nil {
		t.Fatal(err)
	}
	check("", "present")
	check(name, "invalid")
	check(sibling, "present")
	check(base, "invalid")
	check(filepath.Join(base, "absent"), "invalid")
}

func TestDeviceReport(t *testing.T) {
	plan := libraryPreset()
	log := `Tenon NGX: selected Test GPU (12 GB) (vendor=0x10de, driver=4321)
Tenon NGX: capability=sr available=1 update=-1 minimum=0.00 init=0x00000000 query=0x00000000
Tenon NGX: capability=fg available=-1 update=1 minimum=575.09 init=0x00000000 query=0x00000000
Tenon NGX: vram=sr allocated=16777216 query=0x00000000
Tenon NGX: vram=fg estimated=unknown query=0x00000001
Tenon NGX: optimal=640x360 minimum=500x270 maximum=900x600
Tenon | Vulkan NGX DLSS 640x360 -> 1280x720 preset=1 model=- target=0
/tmp/private-path
`
	r := plan.report(strings.ReplaceAll(log, "\n", "\r\n"), 0)
	if r.Status != "ready" || r.Test || r.Adapter != "Test GPU (12 GB)" || r.Driver != "4321" ||
		r.Input != "640x360" || r.Minimum != "500x270" || r.Maximum != "900x600" || r.Allocated != "16777216" ||
		r.Estimate != "" || r.Features["fg"] != (capability{"-1", true, "575.09"}) || len(r.Features) != 2 {
		t.Fatalf("%+v", r)
	}
	encoded, _ := json.Marshal(r)
	if bytes.Contains(encoded, []byte("private-path")) {
		t.Fatal(string(encoded))
	}
	if plan.report(log, 2).Status != "conflict" || plan.report(log, 77).Status != "unsupported" ||
		plan.report("", 0).Status == "ready" {
		t.Fatal("unexpected device status")
	}
	plan.Frames = "auto"
	if plan.report(log, 0).Status == "ready" {
		t.Fatal("missing generation record")
	}
	log += "Tenon | Vulkan NGX generation=-1 maximum=4 target=0\n"
	if r := plan.report(log, 0); r.Status != "ready" || r.Limit != "4" {
		t.Fatal(r)
	}
	plan.Refresh = 144
	if plan.report(log, 0).Status == "ready" {
		t.Fatal("game ignored the display target")
	}
	log = strings.Replace(log, "maximum=4 target=0", "maximum=4 target=144", 1)
	if plan.report(log, 0).Status != "ready" {
		t.Fatal("valid refresh target")
	}
	args, err := plan.arguments()
	if err != nil || !strings.HasSuffix(strings.Join(args, " "), "--frame-generation auto --frame-target 144") {
		t.Fatal(args, err)
	}
	plan.Mode = "performance"
	if plan.report(log, 0).Status == "ready" {
		t.Fatal("a different preset was accepted")
	}
	if r := plan.report("Tenon NGX: create failed (0xbad00001)\n", 77); r.Reason != "0xbad00001" {
		t.Fatal(r)
	}
}
