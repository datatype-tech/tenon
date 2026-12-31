package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

/** A sparse run can omit draws, but never the exact positions in its sampled intervals. */
func TestReplayOffsets(t *testing.T) {
	data := []byte("original")
	for n := 2; n <= 6; n++ {
		req := captureRequest{Reference: true}
		req.Device = &devicePlan{Frames: fmt.Sprintf("%dx", n)}
		step := req.step()
		m := captureManifest{DemoStep: step, SamplingHz: 60 / step, Generated: n - 1, Items: []captureItem{{Index: 0}}}
		for i := 1; i < n; i++ {
			m.Items = append(m.Items, captureItem{Index: 15, Slot: i, Slots: n - 1})
		}
		m.Items = append(m.Items, captureItem{Index: 15})
		p := req.replay(data, m)
		digest := fmt.Sprintf("%x", sha256.Sum256(data))
		if p == nil || p.grid.Source != digest || !strings.HasPrefix(p.argument(), digest+":0,") || len(p.ticks) != n+1 {
			t.Fatal(n, p)
		}
		input := "960x540"
		base := captureManifest{Version: 2, Grid: &p.grid, SamplingHz: 60, Width: 960, Height: 540,
			DemoStep: step, Rendered: 15*step + 1, Stride: 1, Backend: "compute", Images: "rendered"}
		for i, tick := range p.ticks {
			if i != 0 && tick*n != 14*step*n+i*step {
				t.Fatal(n, i, tick)
			}
			base.Items = append(base.Items, captureItem{File: fmt.Sprintf("frame_%06d.png", tick), Index: tick,
				Input: &input, Source: "rendered"})
		}
		if !p.matches(base) {
			t.Fatal(n, base)
		}
		other := p.grid
		other.Source = strings.Repeat("0", 64)
		base.Grid = &other
		if p.matches(base) {
			t.Fatal("unrelated ZIP")
		}
		base.Grid = &p.grid
		base.Items[1].Index++
		if p.matches(base) {
			t.Fatal("shifted image")
		}
		m.Items[1].Slots++
		if req.replay(data, m) != nil {
			t.Fatal("different frame factor")
		}
	}
	for _, mode := range []string{"auto", "off", "", "7x"} {
		r := captureRequest{Reference: true}
		r.Device = &devicePlan{Frames: mode}
		if r.canReplay() {
			t.Fatal(mode)
		}
	}
}

/** Stopping reference rendering leaves the two original passes readable by their exact session ID. */
func TestStopReference(t *testing.T) {
	c := session(nil, machine{})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	c.cancel = cancel
	c.capture = captureReport{ID: 9, Phase: "reference", Native: &capturePass{data: []byte("native")},
		Device: &capturePass{data: []byte("device")}}
	input := func(s string) *json.Decoder { return json.NewDecoder(strings.NewReader(s)) }
	if _, err := c.frameAction("capture-stop", input(`{"id":9}`)); err != nil || ctx.Err() == nil {
		t.Fatal("reference still running", err)
	}
	for _, kind := range []string{"native", "device", "reference"} {
		w := httptest.NewRecorder()
		c.frameFile(w, input(`{"id":9,"pass":"`+kind+`"}`))
		if kind == "reference" && w.Code != 404 || kind != "reference" && w.Body.String() != kind {
			t.Fatal(kind, w.Code)
		}
	}
	c.capture.Reference = &capturePass{data: []byte("file")}
	w := httptest.NewRecorder()
	c.frameFile(w, input(`{"id":9,"pass":"reference"}`))
	if w.Code != 200 || w.Body.String() != "file" {
		t.Fatal(w)
	}
}
