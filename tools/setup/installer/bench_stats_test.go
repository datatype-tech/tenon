package main

import (
	"os"
	"path/filepath"
	"testing"
)

/** Isolate interval statistics from the launcher's adapter preflight. */
func (doc *benchTrace) measure(output outputSize, p *devicePlan) (*measurement, error) {
	return doc.checkedMeasurement(output, p, nil)
}

/** Generate a slow warm-up and a single measured outlier on a continuous queue clock. */
func sampleTrace(fg bool) benchTrace {
	doc := benchTrace{Presentation: "vulkan"}
	var previous pacingBatch
	var now int64
	serial := 0
	for i := 0; i < benchFrames; i++ {
		f := renderFrame{Frame: i, StepBudget: 2, Width: 960, Height: 540, FilmWidth: 960, FilmHeight: 540,
			Rays: 960, Rows: 540, AA: "off", View: "beauty", Backend: "compute", Presentation: "vulkan", Pacing: previous}
		if fg {
			f.Rays, f.Rows = 480, 270
			f.AA, f.DLSS, f.DLSSModel = "dlss+rr", "balanced", "default"
			f.RayReconstruction = true
			f.FrameMultiplier, f.FrameLimit, f.DLSSFrame = 2, 6, i+1
			f.Generated, f.TotalGenerated = 1, i+1
		}
		doc.TraceEvents = append(doc.TraceEvents, traceEvent{"X", "tenon", "trace", f})
		previous = pacingBatch{Source: "queue"}
		now += 10000
		if i < warmFrames || i == benchFrames-1 {
			now += 50000
		}
		push := func(kind string, us int64) {
			serial++
			previous.Presents = append(previous.Presents, presentEvent{serial, 1, i, kind, "ok", us})
		}
		if fg {
			push("generated", now-3000)
		}
		push("real", now)
	}
	doc.Pacing = previous
	return doc
}

func samplePlan() *devicePlan {
	return &devicePlan{Height: 540, Mode: "balanced", Frames: "2x", Rays: true, Model: "default"}
}

func TestBenchmarkStats(t *testing.T) {
	for _, fg := range []bool{false, true} {
		doc := sampleTrace(fg)
		var plan *devicePlan
		expected := 0
		if fg {
			plan = samplePlan()
			expected = 40
		}
		m, err := doc.measure(outputSize{960, 540}, plan)
		if err != nil || m.Generated != expected || m.Frames != 40 || m.DurationUS != 450000 ||
			m.FPS != float64(40)/0.45 || m.Submitted != float64(40+expected)/0.45 ||
			m.MedianMS != 10 || m.P95MS != 10 || len(m.Intervals) != 40 || m.Intervals[39] != 60000 {
			t.Fatalf("bad sample (%v) %+v: %v", fg, m, err)
		}
	}
}

func TestBenchmarkIncomplete(t *testing.T) {
	for i, edit := range []func(*benchTrace){
		func(d *benchTrace) { d.Presentation = "cpu" },
		func(d *benchTrace) { d.Pacing.Errors++ },
		func(d *benchTrace) { d.Pacing.Lost++ },
		func(d *benchTrace) { d.Pacing.Source = "unknown" },
		func(d *benchTrace) { d.Pacing.Presents = nil },
		func(d *benchTrace) { d.Pacing.Presents[0].Kind = "redraw" },
		func(d *benchTrace) { d.Pacing.Presents[1].StartUs = 1 },
		func(d *benchTrace) { d.Pacing.Presents[1].Swap++ },
		func(d *benchTrace) { d.Pacing.Presents[1].Frame-- },
		func(d *benchTrace) { d.Pacing.Presents[0].Result = "skipped" },
		func(d *benchTrace) { d.Pacing.Presents[0].ID-- },
		func(d *benchTrace) { d.TraceEvents[10].Args.Width++ },
		func(d *benchTrace) { d.TraceEvents[10].Args.RayReconstruction = false },
		func(d *benchTrace) { d.TraceEvents[10].Args.DLSSModel = "E" },
		func(d *benchTrace) { d.TraceEvents[10].Args.StepBudget = 0 },
		func(d *benchTrace) { d.TraceEvents[10].Args.Generated = 0 },
		func(d *benchTrace) { d.TraceEvents[10].Args.TotalGenerated-- },
		func(d *benchTrace) { d.TraceEvents[10].Args.FrameMultiplier = 3 },
		func(d *benchTrace) { d.TraceEvents[10].Args.DLSSFrame = 0 },
		func(d *benchTrace) { d.TraceEvents[10].Args.FrameTarget = 60 },
		func(d *benchTrace) { d.TraceEvents[10].Args.Frame = 0 },
		func(d *benchTrace) { d.TraceEvents = d.TraceEvents[:benchFrames-1] },
		func(d *benchTrace) { d.TraceEvents = append(d.TraceEvents, d.TraceEvents[0]) },
	} {
		doc := sampleTrace(true)
		edit(&doc)
		if _, err := doc.measure(outputSize{960, 540}, samplePlan()); err == nil {
			t.Errorf("invalid case %d accepted", i)
		}
	}
}

func TestBenchmarkFiles(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "run.json")
	for _, body := range []string{"{", "{} []"} {
		if err := os.WriteFile(file, []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := readBenchmark(file); err == nil {
			t.Fatal(body)
		}
	}
	if err := os.Truncate(file, traceLimit+1); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{dir, file, file + "-partial"} {
		if _, err := readBenchmark(name); err == nil {
			t.Fatal(name)
		}
	}
}
