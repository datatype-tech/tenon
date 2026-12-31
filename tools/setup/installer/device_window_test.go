package main

import (
	"math"
	"strings"
	"testing"
)

/** Replace the mock trace's queue with sequential real frames at any supported multiplier. */
func windowTrace(factor int) benchTrace {
	doc := shortProbe()
	doc.Reflex = "off"
	prior := pacingBatch{}
	count, serial := 0, 0
	for i := range doc.TraceEvents {
		f := &doc.TraceEvents[i].Args
		f.Pacing, f.Reflex, f.NVPresent = prior, "off", 0
		f.FrameMultiplier = factor
		if factor == 0 {
			f.FrameLimit = 0
		}
		f.Generated = 0
		if i > 0 && factor > 1 {
			f.Generated = factor - 1
		}
		count += f.Generated
		f.TotalGenerated = count
		prior = pacingBatch{Source: "queue"}
		for n := 0; n <= f.Generated; n++ {
			kind := "generated"
			if n == f.Generated {
				kind = "real"
			}
			serial++
			prior.Presents = append(prior.Presents, presentEvent{serial, 1, i, kind, "ok", int64(serial * 1000)})
		}
	}
	doc.Pacing = prior
	return doc
}

func TestWindowPlans(t *testing.T) {
	const generation = "Tenon | Vulkan NGX generation=2 maximum=6 target=0\n"
	base := strings.Replace(reflexProbe, "boost | revision 2", "off | revision 0", 1)
	for _, latency := range []string{"off", "auto"} {
		for _, option := range []string{"off", "auto", "2x", "3x", "4x", "5x", "6x"} {
			p := samplePlan()
			p.Reflex, p.Frames = latency, option
			factor, log := 0, base
			switch option {
			case "off":
				log = strings.Replace(base, generation, "", 1)
			case "auto":
				factor = 1
				log = strings.Replace(base, "generation=2", "generation=-1", 1)
			default:
				factor = int(option[0] - '0')
				log = strings.Replace(base, "generation=2", "generation="+option[:1], 1)
			}
			doc := windowTrace(factor)
			initial := p.report(log, 0)
			result := p.verifyWindow(&doc, log, initial)
			want := windowReport{Rendered: 3, Generated: 2 * max(0, factor-1), Resets: 1, Reflex: "off"}
			if result == nil || *result != want {
				t.Fatal(p, initial, result, want)
			}
		}
	}
}

func TestWindowHistory(t *testing.T) {
	p := samplePlan()
	p.Reflex = "auto"
	initial := p.report(reflexProbe, 0)
	for _, edit := range []func(*benchTrace){
		func(d *benchTrace) { d.TraceEvents[0].Args.DLSSReset = false },
		func(d *benchTrace) { d.TraceEvents[0].Args.Jitter = []float64{0, math.NaN()} },
		func(d *benchTrace) { d.TraceEvents[1].Args.Jitter = nil },
		func(d *benchTrace) { d.TraceEvents[1].Args.Jitter[0] = 0.25 },
		func(d *benchTrace) { d.TraceEvents[2].Args.DLSSResets++ },
		func(d *benchTrace) { d.TraceEvents[2].Args.DLSSReset = true },
		func(d *benchTrace) { d.TraceEvents[1].Args.Rays++ },
		func(d *benchTrace) { d.TraceEvents[1].Args.FrameLimit-- },
		func(d *benchTrace) { d.Pacing.Presents[1].ID++ },
		func(d *benchTrace) { d.TraceEvents[1].Args.Reflex = "off" },
	} {
		doc := shortProbe()
		edit(&doc)
		if p.verifyWindow(&doc, reflexProbe, initial) != nil {
			t.Fatal("invalid render or presentation history")
		}
	}
	doc := shortProbe()
	for _, bad := range []string{"off | revision 2", "on | revision 0", "on | revision 1", "off | revision 00"} {
		log := strings.Replace(reflexProbe, "boost | revision 2", bad, 1)
		if p.verifyWindow(&doc, log, initial) != nil {
			t.Fatal("mismatched Reflex", bad)
		}
	}
	if p.verifyWindow(&doc, reflexProbe, initial) == nil {
		t.Fatal("auto should resolve from the swapchain")
	}
}

/** Reject ambiguous device switches, duplicate sessions and inconsistent input rectangles. */
func TestProbeConsistency(t *testing.T) {
	p := samplePlan()
	for _, bad := range []string{
		reflexProbe + "Tenon NGX: selected Test software (vendor=0x10005, driver=12345)\n",
		reflexProbe + "Tenon | Vulkan NGX generation=2 maximum=6 target=0\n",
		reflexProbe + "Tenon | Vulkan NGX DLSS + RR 480x270 -> 960x540 preset=2 model=- target=0\n",
		strings.ReplaceAll(reflexProbe, "480x270", "0x1"),
		strings.ReplaceAll(reflexProbe, "480x270", "540x541"),
		strings.ReplaceAll(reflexProbe, "480x270", "961x270"),
	} {
		if p.report(bad, 0).Status == "ready" {
			t.Fatal("contradictory device report", bad)
		}
	}
	f := shortProbe().TraceEvents[1].Args
	p.Frames = "4x"
	if f.matches(1, outputSize{960, 540}, p) {
		t.Fatal("accepted a lower fixed multiplier")
	}
	p.Mode = "dlaa"
	p.Frames = "2x"
	dlaa := strings.NewReplacer("DLSS + RR", "DLAA + RR", "preset=2", "preset=5").Replace(reflexProbe)
	if p.report(dlaa, 0).Status == "ready" || p.report(strings.Replace(dlaa, "480x270", "960x540", 1), 0).Status != "ready" {
		t.Fatal("DLAA must be native resolution")
	}
}
