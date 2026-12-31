package main

import "testing"

func feedbackTrace() benchTrace {
	doc := sampleTrace(true)
	doc.Reflex = "boost"
	for i := range doc.TraceEvents {
		f := &doc.TraceEvents[i].Args
		f.Reflex = "boost"
		f.NVPresent = 100 + i
		f.Pacing.Source = "google"
	}
	doc.Pacing.Source = "google"
	return doc
}

func TestMeasuredFeedback(t *testing.T) {
	doc := feedbackTrace()
	/** Frame 16 is the first measured frame. It has queue IDs 33 and 34 and Reflex ID 116. */
	doc.TraceEvents[18].Args.Pacing.Display = []screenReport{
		{34, 1, 49000}, {32, 1, 26000}, {33, 1, 42000}, {31, 1, 2000},
	}
	doc.Pacing.Display = []screenReport{{36, 1, 72000}, {37, 1, 81000}}
	doc.TraceEvents[21].Args.NVTiming = []latencyReport{
		{115, 25000, 12000}, {116, 12000, 7000}, {117, 14000, 8000},
	}
	doc.NVTiming = []latencyReport{{121, 10000, 4000}}
	m, err := doc.measure(outputSize{960, 540}, samplePlan())
	if err != nil || m.Timing == nil || m.Timing.Reflex != "boost" {
		t.Fatal(err, m)
	}
	feedback := m.Timing
	if feedback.Screen == nil || *feedback.Screen != (durations{3, 9, 16}) {
		t.Fatal("gaps must not be bridged", feedback.Screen)
	}
	if feedback.Input == nil || *feedback.Input != (durations{3, 12, 14}) ||
		feedback.GPU == nil || *feedback.GPU != (durations{3, 7, 8}) {
		t.Fatal("incorrect warm-up exclusion", feedback.Input, feedback.GPU)
	}
}

func TestOmitIncompleteFeedback(t *testing.T) {
	doc := sampleTrace(false)
	m, err := doc.measure(outputSize{960, 540}, nil)
	if err != nil || m.Timing != nil {
		t.Fatal("queue-only trace acquired synthetic timings")
	}
	for _, records := range [][]screenReport{
		{{32, 1, 3000}, {33, 1, 3500}, {33, 1, 4000}},
		{{32, 1, 3000}, {33, 1, 3500}, {34, 2, 4000}},
		{{32, 1, 3000}, {33, 1, 2900}},
		{{32, 1, 3000}, {34, 1, 5000}},
		{{0, 1, 3000}, {33, 1, 5000}},
		{{32, 1, 3000}, {33, 1, 5000}, {120, 1, 6000}},
	} {
		doc := feedbackTrace()
		doc.Pacing.Display = records
		m, err := doc.measure(outputSize{960, 540}, samplePlan())
		if err != nil || m.Timing.Screen != nil || m.Timing.Input != nil || m.FPS <= 0 {
			t.Fatal("unexpected timing", records, m, err)
		}
	}
	for _, records := range [][]latencyReport{
		{{116, 12500, 6500}, {116, 12000, 6000}},
		{{999, 12500, 6500}},
		{{116, 12000, 13000}},
		{{101, 12000, 8000}},
		{{116, 0, 0}},
	} {
		doc := feedbackTrace()
		doc.NVTiming = records
		m, err := doc.measure(outputSize{960, 540}, samplePlan())
		if err != nil || m.Timing.Input != nil || m.Timing.GPU != nil {
			t.Fatal("unexpected latency", records, m, err)
		}
	}
}
