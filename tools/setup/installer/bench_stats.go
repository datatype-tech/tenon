package main

import (
	"sort"
	"time"
)

/** Queue timing only. Generated presents are counted separately from real render intervals. */
type measurement struct {
	Adapter           renderDevice   `json:"adapter"`
	Test              bool           `json:"test"`
	Frames            int            `json:"frames"`
	Generated         int            `json:"generated"`
	DurationUS        int64          `json:"durationUs"`
	FPS               float64        `json:"fps"`
	Submitted         float64        `json:"submitted"`
	MedianMS          float64        `json:"medianMs"`
	P95MS             float64        `json:"p95Ms"`
	MinWidth          int            `json:"minWidth"`
	MaxWidth          int            `json:"maxWidth"`
	Intervals         []int64        `json:"intervalsUs"`
	Timing            *driverSummary `json:"timing,omitempty"`
	GeneratedPerFrame []int          `json:"generatedPerFrame"`
}

/** A trace event precedes its real present. Drain every batch plus the final one at shutdown. */
func (doc *benchTrace) collect(count int) ([]renderFrame, []presentEvent) {
	var frames []renderFrame
	var events []presentEvent
	appendBatch := func(batch pacingBatch) bool {
		if batch.Lost != 0 || batch.Errors != 0 || len(events)+len(batch.Presents) > count*6 {
			return false
		}
		if len(batch.Presents) > 0 && batch.Source != "queue" && batch.Source != "google" {
			return false
		}
		events = append(events, batch.Presents...)
		return true
	}
	for _, e := range doc.TraceEvents {
		if e.Name != "trace" || e.Ph != "X" || e.Cat != "tenon" {
			continue
		}
		if len(frames) >= count || !appendBatch(e.Args.Pacing) {
			return nil, nil
		}
		frames = append(frames, e.Args)
	}
	if doc.Presentation != "vulkan" || len(frames) != count || !appendBatch(doc.Pacing) || len(events) < len(frames) {
		return nil, nil
	}
	return frames, events
}

/** Require sequential submissions on a single swapchain. Reject redraws and missing presents. */
func timeline(frames []renderFrame, events []presentEvent) ([]int64, bool) {
	var previous int64
	var real []int64
	count, generated := 0, 0
	for i, e := range events {
		if len(real) >= len(frames) || e.Frame != len(real) || e.Result != "ok" || e.StartUs <= previous ||
			e.ID != i+1 || e.Swap <= 0 || e.Swap != events[0].Swap {
			return nil, false
		}
		previous = e.StartUs
		switch e.Kind {
		case "generated":
			count++
			generated++
		case "real":
			f := frames[e.Frame]
			if count != f.Generated || generated != f.TotalGenerated {
				return nil, false
			}
			count = 0
			real = append(real, e.StartUs)
		default:
			return nil, false
		}
	}
	return real, len(real) == len(frames)
}

/** Exclude warm-up frames. Measure the next forty intervals through the last real present. */
func (doc *benchTrace) checkedMeasurement(output outputSize, p *devicePlan, initial *deviceResult) (*measurement, error) {
	frames, events := doc.collect(benchFrames)
	if len(frames) != benchFrames {
		return nil, invalidTrace
	}
	for i, f := range frames {
		if !f.matches(i, output, p) {
			return nil, invalidTrace
		}
	}
	if initial != nil && (p == nil || !initial.pilotMatches(*p, frames)) {
		return nil, invalidTrace
	}
	points, ok := timeline(frames, events)
	if !ok {
		return nil, invalidTrace
	}
	m := &measurement{Frames: sampleFrames, MinWidth: output.Width}
	if p != nil && !p.latencyMatches(doc, frames) {
		return nil, invalidTrace
	}
	m.Timing = doc.diagnostics(frames, events)
	m.DurationUS = points[benchFrames-1] - points[warmFrames-1]
	if m.DurationUS <= 0 || m.DurationUS > benchLimit.Microseconds() {
		return nil, invalidTrace
	}
	for i := warmFrames; i < benchFrames; i++ {
		f := frames[i]
		m.MinWidth = min(m.MinWidth, f.Rays)
		m.MaxWidth = max(m.MaxWidth, f.Rays)
		m.Generated += f.Generated
		m.Intervals = append(m.Intervals, points[i]-points[i-1])
		m.GeneratedPerFrame = append(m.GeneratedPerFrame, f.Generated)
	}
	seconds := float64(m.DurationUS) / float64(time.Second/time.Microsecond)
	m.FPS = float64(sampleFrames) / seconds
	m.Submitted = float64(sampleFrames+m.Generated) / seconds
	sorted := append([]int64(nil), m.Intervals...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i] < sorted[j] })
	m.MedianMS = float64(sorted[sampleFrames/2-1]+sorted[sampleFrames/2]) / 2000
	m.P95MS = float64(sorted[(sampleFrames*95-1)/100]) / 1000
	return m, nil
}
