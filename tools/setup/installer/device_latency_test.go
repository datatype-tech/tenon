package main

import (
	"slices"
	"strings"
	"testing"
)

const reflexProbe = `TEST ONLY | mock GPU for device plan
Tenon NGX: selected Test software (vendor=0x10005, driver=12345)
Tenon | Vulkan NGX generation=2 maximum=6 target=0
Tenon | Vulkan NGX DLSS + RR 480x270 -> 960x540 preset=2 model=- target=0
Tenon | Vulkan compute RT | Test software
Tenon | Vulkan adapter | type=4 vendor=0x10005 device=0x0000 driver=12345
Tenon | Vulkan swapchain | Reflex boost | revision 2
`

func shortProbe() benchTrace {
	doc := feedbackTrace()
	doc.Pacing = doc.TraceEvents[latencyFrames].Args.Pacing
	doc.TraceEvents = doc.TraceEvents[:latencyFrames]
	for i := range doc.TraceEvents {
		f := &doc.TraceEvents[i].Args
		f.DLSSReset, f.DLSSResets = i == 0, 1
		f.Jitter = [][]float64{{0, -0.16666667}, {-0.25, 0.16666667}, {0.25, -0.38888889}}[i]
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
	for i := range doc.Pacing.Presents {
		doc.Pacing.Presents[i].ID--
	}
	return doc
}

/** Check the actual windowed frames, including final presents flushed after the last trace. */
func TestDeviceReflexProbe(t *testing.T) {
	p := samplePlan()
	p.Reflex = "boost"
	initial := p.report(reflexProbe, 0)
	doc := shortProbe()
	if result := p.verifyWindow(&doc, reflexProbe, initial); result == nil || result.Revision != 2 {
		t.Fatal(initial, result)
	}
	for _, edit := range []func(*benchTrace){
		func(d *benchTrace) { d.TraceEvents[0].Args.Reflex = "on" },
		func(d *benchTrace) { d.Reflex = "on" },
		func(d *benchTrace) { d.TraceEvents[1].Args.NVPresent = d.TraceEvents[0].Args.NVPresent },
		func(d *benchTrace) { d.TraceEvents[0].Args.NVPresent = 0 },
		func(d *benchTrace) { d.TraceEvents[1].Args.DLSS = "quality" },
		func(d *benchTrace) { d.Pacing.Presents = nil },
		func(d *benchTrace) { d.TraceEvents = d.TraceEvents[:latencyFrames-1] },
	} {
		bad := shortProbe()
		edit(&bad)
		if p.verifyWindow(&bad, reflexProbe, initial) != nil {
			t.Fatal("accepted inconsistent window trace")
		}
	}
	for _, pair := range [][2]string{{"revision 2", "revision 0"}, {"boost", "on"}, {"driver=12345", "driver=12346"},
		{"vendor=0x10005", "vendor=0x10de"}, {"selected Test", "selected Wrong"}, {"preset=2", "preset=1"}, {"compute RT | Test", "compute RT | Wrong"}, {"swapchain", "other"}} {
		changed := strings.ReplaceAll(reflexProbe, pair[0], pair[1])
		if p.verifyWindow(&doc, changed, initial) != nil {
			t.Fatal("accepted incompatible window", pair)
		}
	}
	if p.verifyWindow(&doc, reflexProbe+reflexProbe, initial) != nil {
		t.Fatal("accepted duplicate GPU records")
	}
	initial.Test = false
	physical := strings.Replace(reflexProbe, "TEST ONLY |", "", 1)
	if p.verifyWindow(&doc, physical, initial) != nil {
		t.Fatal("accepted non-NVIDIA hardware")
	}
	physical = strings.ReplaceAll(physical, "0x10005", "0x10de")
	initial = p.report(physical, 0)
	if p.verifyWindow(&doc, physical, initial) == nil {
		t.Fatal("refused consistent vendor records")
	}
	initial.Driver = ""
	if p.verifyWindow(&doc, physical, initial) != nil {
		t.Fatal("missing headless driver")
	}
}

func TestDeviceReflexArguments(t *testing.T) {
	p := samplePlan()
	for _, mode := range []string{"", "auto", "off", "on", "boost", "Boost", "on --ticks", "all"} {
		p.Reflex = mode
		args, err := p.arguments()
		valid := slices.Contains([]string{"", "auto", "off", "on", "boost"}, mode)
		if (err == nil) != valid || p.checkLatency() != (mode == "boost" || mode == "on") {
			t.Fatal(mode, args, err)
		}
		if index := slices.Index(args, "--reflex"); (index != -1) != (valid && mode != "") || (index >= 0 && args[index+1] != mode) {
			t.Fatal(mode, args)
		}
	}
	p.Reflex = "off"
	doc := feedbackTrace()
	doc.Reflex = "off"
	for i := range doc.TraceEvents {
		doc.TraceEvents[i].Args.Reflex = "off"
	}
	if _, err := doc.measure(outputSize{960, 540}, p); err == nil {
		t.Fatal("inactive Reflex with marker IDs")
	}
	for i := range doc.TraceEvents {
		doc.TraceEvents[i].Args.NVPresent = 0
	}
	if _, err := doc.measure(outputSize{960, 540}, p); err != nil {
		t.Fatal(err)
	}
}
