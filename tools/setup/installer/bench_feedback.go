package main

import "slices"

/** Optional clocks come from the driver. They are never synthesized from CPU submission times. */
type screenReport struct {
	ID, Swap int
	ActualUs int64
}

type latencyReport struct {
	ID                  int
	InputToGpuUs, GpuUs int64
}

type durations struct {
	Samples  int     `json:"samples"`
	MedianMS float64 `json:"medianMs"`
	P95MS    float64 `json:"p95Ms"`
}

type driverSummary struct {
	Reflex string     `json:"reflex,omitempty"`
	Screen *durations `json:"display,omitempty"`
	Input  *durations `json:"inputToGpu,omitempty"`
	GPU    *durations `json:"gpu,omitempty"`
}

func summarizeTime(samples []int64) *durations {
	n := len(samples)
	if n == 0 {
		return nil
	}
	slices.Sort(samples)
	median := (float64(samples[(n-1)/2]) + float64(samples[n/2])) / 2000
	return &durations{Samples: n, MedianMS: median, P95MS: float64(samples[(n*95-1)/100]) / 1000}
}

/** Display feedback may arrive out of order and can omit frames.
 * Keep only adjacent, individually identified queue submissions, including generated frames.
 */
func (doc *benchTrace) displayIntervals(frames []renderFrame, events []presentEvent) *durations {
	stamps := make([]int64, len(events))
	add := func(batch pacingBatch) bool {
		if len(batch.Display) > 0 && batch.Source != "google" {
			return false
		}
		for _, reply := range batch.Display {
			i := reply.ID - 1
			if reply.ID < 1 || reply.ID > len(events) || reply.Swap != events[i].Swap ||
				stamps[i] != 0 || reply.ActualUs <= 0 {
				return false
			}
			stamps[i] = reply.ActualUs
		}
		return true
	}
	for _, f := range frames {
		if !add(f.Pacing) {
			return nil
		}
	}
	if !add(doc.Pacing) {
		return nil
	}
	var gaps []int64
	var last int64
	for i, stamp := range stamps {
		if stamp == 0 {
			continue
		}
		if stamp <= last {
			return nil
		}
		last = stamp
		if events[i].Frame >= warmFrames && i > 0 && stamps[i-1] > 0 {
			gaps = append(gaps, stamp-stamps[i-1])
		}
	}
	return summarizeTime(gaps)
}

/** Match the driver's real-frame present IDs. These differ from swapchain submission IDs. */
func (doc *benchTrace) latencySamples(frames []renderFrame) (*durations, *durations) {
	indices := make(map[int]int, len(frames))
	last := 0
	for i, f := range frames {
		if f.NVPresent <= last || f.Reflex != doc.Reflex {
			return nil, nil
		}
		indices[f.NVPresent] = i
		last = f.NVPresent
	}
	var input, gpu []int64
	add := func(samples []latencyReport) bool {
		for _, s := range samples {
			index, ok := indices[s.ID]
			if !ok || s.GpuUs < 0 || s.InputToGpuUs < s.GpuUs || s.InputToGpuUs > benchLimit.Microseconds() {
				return false
			}
			delete(indices, s.ID)
			if index >= warmFrames && s.InputToGpuUs > 0 && s.GpuUs > 0 {
				input = append(input, s.InputToGpuUs)
				gpu = append(gpu, s.GpuUs)
			}
		}
		return true
	}
	for _, f := range frames {
		if !add(f.NVTiming) {
			return nil, nil
		}
	}
	if !add(doc.NVTiming) {
		return nil, nil
	}
	return summarizeTime(input), summarizeTime(gpu)
}

/** Omit unsupported or inconsistent optional counters without replacing valid queue measurements. */
func (doc *benchTrace) diagnostics(frames []renderFrame, events []presentEvent) *driverSummary {
	timing := &driverSummary{Screen: doc.displayIntervals(frames, events)}
	if doc.Reflex == "on" || doc.Reflex == "boost" {
		timing.Reflex = doc.Reflex
		timing.Input, timing.GPU = doc.latencySamples(frames)
	}
	if timing.Screen == nil && timing.Reflex == "" {
		return nil
	}
	return timing
}
