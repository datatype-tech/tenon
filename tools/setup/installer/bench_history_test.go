package main

import (
	"strings"
	"testing"
)

/** Match the full pilot to the device approved during initialization, including automatic Reflex. */
func TestPilotDriver(t *testing.T) {
	p := *samplePlan()
	p.Reflex = "auto"
	source := p.report(reflexProbe, 0)
	adapter, ok := adapterFrom(reflexProbe)
	if !ok || source.Status != "ready" {
		t.Fatal(source)
	}
	b := benchRequest{checks: map[devicePlan]*deviceResult{p: source.receipt()}}
	resolved, phase := b.resolveBenchmark(p, reflexProbe, adapter)
	if resolved == nil || phase != "" || resolved.Reflex != "boost" || p.Reflex != "auto" {
		t.Fatal(phase, resolved)
	}
	for _, update := range []func(*deviceResult){
		func(v *deviceResult) { v.Driver = "77" },
		func(v *deviceResult) { v.Adapter = "Other GPU" },
		func(v *deviceResult) { v.Vendor = "0x10de" },
		func(v *deviceResult) { v.Status = "unsupported" },
		func(v *deviceResult) { v.Reflex, v.Revision = "on", 2 },
		func(v *deviceResult) { v.Reflex, v.Revision = "boost", 1 },
	} {
		original := source.receipt()
		update(original)
		b.checks[p] = original
		if plan, code := b.resolveBenchmark(p, reflexProbe, adapter); plan != nil || code != "mismatch" {
			t.Fatal(plan, code)
		}
	}
	b.checks[p] = nil
	if _, code := b.resolveBenchmark(p, reflexProbe, adapter); code != "mismatch" {
		t.Fatal(code)
	}
	b.checks[p] = source.receipt()
	for _, edit := range [][2]string{{"TEST ONLY |", ""}, {"480x270", "488x270"}, {"driver=12345", "driver=13"},
		{"revision 2", "revision 0"}, {"maximum=6", "maximum=5"}} {
		log := strings.Replace(reflexProbe, edit[0], edit[1], 1)
		if got, reason := b.resolveBenchmark(p, log, adapter); got != nil || reason != "invalid" {
			t.Fatal(edit, reason)
		}
	}
}

/** Reproduce actual priming. The first frame has no generated submission. */
func fullPilot() benchTrace {
	doc := feedbackTrace()
	for i := range doc.TraceEvents {
		f := &doc.TraceEvents[i].Args
		f.DLSSReset, f.DLSSResets = i == 0, 1
		f.Jitter = []float64{jitterSample(i%32+1, 2), jitterSample(i%32+1, 3)}
		f.TotalGenerated = i
		if i == 0 {
			f.Generated = 0
		}
		if i == 1 {
			f.Pacing.Presents = f.Pacing.Presents[1:]
		}
		for j := range f.Pacing.Presents {
			f.Pacing.Presents[j].ID--
		}
	}
	for j := range doc.Pacing.Presents {
		doc.Pacing.Presents[j].ID--
	}
	return doc
}

/** Cover sample wrap, changing input scale, mode drift, reset history and final presentation. */
func TestPilotHistory(t *testing.T) {
	p := *samplePlan()
	p.Reflex = "boost"
	check := p.report(reflexProbe, 0)
	evaluate := func(doc benchTrace) bool {
		_, err := doc.checkedMeasurement(p.output(), &p, &check)
		return err == nil
	}
	doc := fullPilot()
	if !evaluate(doc) || doc.TraceEvents[32].Args.Jitter[0] != 0 || doc.TraceEvents[31].Args.Jitter[0] != -0.484375 {
		t.Fatal("history rejected")
	}
	for _, change := range []func(*renderFrame){
		func(f *renderFrame) { f.DLSSReset = !f.DLSSReset },
		func(f *renderFrame) { f.DLSSResets++ },
		func(f *renderFrame) { f.Jitter[1] += 0.001 },
		func(f *renderFrame) { f.Jitter = nil },
		func(f *renderFrame) { f.FrameLimit-- },
		func(f *renderFrame) { f.Reflex = "off" },
		func(f *renderFrame) { f.NVPresent = 0 },
		func(f *renderFrame) { f.Rows++ },
	} {
		for _, pos := range []int{0, 7, warmFrames, benchFrames - 1} {
			d := fullPilot()
			change(&d.TraceEvents[pos].Args)
			if evaluate(d) {
				t.Fatal("changed history", pos)
			}
		}
	}
	f := doc.TraceEvents[8].Args
	f.Rays = f.Width
	f.Jitter = []float64{0, -1.0 / 6}
	if !f.validHistory(8, 1) || f.validHistory(7, 1) {
		t.Fatal("unexpected dynamic sample period")
	}
}
