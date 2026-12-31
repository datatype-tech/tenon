package main

import (
	"math"
	"strconv"
	"strings"
)

/** Retain only the device facts needed to reproduce this check. Never hold raw logs or frame data. */
func (r deviceResult) receipt() *deviceResult {
	r.Window = nil
	r.Features = nil
	return &r
}

func (r *deviceResult) sameDevice(adapter renderDevice) bool {
	return r != nil && r.Status == "ready" && r.Adapter == adapter.Name && r.Driver == adapter.Driver &&
		strings.EqualFold(r.Vendor, adapter.Vendor)
}

/** Resolve automatic Reflex against the actual swapchain before verifying the entire pilot. */
func (b benchRequest) resolveBenchmark(plan devicePlan, log string, adapter renderDevice) (*devicePlan, string) {
	initial := b.checks[plan]
	if !initial.sameDevice(adapter) {
		return nil, "mismatch"
	}
	window := plan.windowDevice(log, *initial)
	if window == nil {
		return nil, "invalid"
	}
	if initial.Reflex != "" && (initial.Reflex != window.Reflex || initial.Revision != window.Revision) {
		return nil, "mismatch"
	}
	plan.Reflex = window.Reflex
	return &plan, ""
}

/** Reproduce the radical inverse used by portable/vk/live_session.c. */
func jitterSample(index, base int) float64 {
	value, weight := 0.0, 1.0
	for index > 0 {
		weight /= float64(base)
		value += float64(index%base) * weight
		index /= base
	}
	return value - .5
}

/** Each reset begins a new sequence. Dynamic resolution changes its period, not its age. */
func (f renderFrame) validHistory(age, resets int) bool {
	if age < 0 || f.Rays < 1 || f.Width < f.Rays || f.DLSSResets != resets || len(f.Jitter) != 2 {
		return false
	}
	ratio := float64(f.Width) / float64(f.Rays)
	period := int(math.Round(8 * ratio * ratio))
	sample := age%period + 1
	for i, value := range f.Jitter {
		if !(math.Abs(value-jitterSample(sample, 2+i)) < 1e-5) {
			return false
		}
	}
	return !f.DLSSReset || f.Generated == 0
}

/** Check every warmup and measured frame, including changes after the first three frames. */
func (r deviceResult) pilotMatches(plan devicePlan, frames []renderFrame) bool {
	age, resets := -1, 0
	for i, f := range frames {
		if f.DLSSReset {
			age = 0
			resets++
		} else if age >= 0 {
			age++
		}
		if !f.validHistory(age, resets) || f.Generated > 0 && f.Generated != f.FrameMultiplier-1 {
			return false
		}
		if plan.Target == 0 || i < latencyFrames {
			if strconv.Itoa(f.Rays)+"x"+strconv.Itoa(f.Rows) != r.Input {
				return false
			}
		}
		if plan.Frames != "off" && strconv.Itoa(f.FrameLimit) != r.Limit {
			return false
		}
	}
	return true
}
