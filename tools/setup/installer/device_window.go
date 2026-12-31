package main

import (
	"regexp"
	"strconv"
	"strings"
)

/** Report queue submissions, never estimated FPS or physical display times. */
type windowReport struct {
	Rendered  int    `json:"rendered"`
	Generated int    `json:"generated"`
	Resets    int    `json:"resets"`
	Reflex    string `json:"-"`
	Revision  int    `json:"-"`
}

var reflexLine = regexp.MustCompile(`^Tenon \| Vulkan swapchain \| Reflex (off|on|boost) \| revision (0|[1-9]\d{0,4})$`)

/** Bind the selected device and model to both invocations. An automatic request may
 * resolve to on or off, but the swapchain and every frame must report the same mode.
 */
func (p devicePlan) windowDevice(log string, initial deviceResult) *windowReport {
	window := p.report(log, 0)
	if initial.Status != "ready" || window.Status != "ready" || window.Test != initial.Test ||
		window.Input != initial.Input || window.Limit != initial.Limit {
		return nil
	}
	adapter, ok := adapterFrom(log)
	if !ok || initial.Adapter != adapter.Name || initial.Driver != adapter.Driver ||
		window.Adapter != adapter.Name || window.Driver != adapter.Driver ||
		!strings.EqualFold(initial.Vendor, adapter.Vendor) || !strings.EqualFold(window.Vendor, adapter.Vendor) ||
		(!initial.Test && !strings.EqualFold(adapter.Vendor, "0x10de")) {
		return nil
	}
	var report *windowReport
	for _, line := range strings.Split(log, "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "Tenon | Vulkan swapchain | Reflex ") {
			continue
		}
		match := reflexLine.FindStringSubmatch(line)
		if match == nil || report != nil {
			return nil
		}
		revision, _ := strconv.Atoi(match[2])
		if (match[1] == "off") != (revision == 0) ||
			(p.Reflex != "" && p.Reflex != "auto" && match[1] != p.Reflex) {
			return nil
		}
		report = &windowReport{Reflex: match[1], Revision: revision}
	}
	return report
}

/** Verify the first samples before the six-frame dynamic input controller can resize.
 * A real-frame-only interval is valid for automatic cadence, cuts and history priming.
 */
func (p devicePlan) verifyWindow(doc *benchTrace, log string, initial deviceResult) *windowReport {
	report := p.windowDevice(log, initial)
	if report == nil {
		return nil
	}
	p.Reflex = report.Reflex
	frames, events := doc.collect(latencyFrames)
	if len(frames) != latencyFrames || !p.latencyMatches(doc, frames) {
		return nil
	}
	age := -1
	for i, frame := range frames {
		if frame.DLSSReset {
			age = 0
			report.Resets++
		} else if age >= 0 {
			age++
		}
		dims := strconv.Itoa(frame.Rays) + "x" + strconv.Itoa(frame.Rows)
		if !frame.matches(i, p.output(), &p) || dims != initial.Input || !frame.validHistory(age, report.Resets) {
			return nil
		}
		if p.Frames != "off" && strconv.Itoa(frame.FrameLimit) != initial.Limit {
			return nil
		}
		if p.Frames != "off" && p.Frames != "auto" && frame.FrameMultiplier != int(p.Frames[0]-'0') {
			return nil
		}
		if frame.Generated > 0 && frame.Generated != frame.FrameMultiplier-1 {
			return nil
		}
		report.Generated += frame.Generated
		report.Rendered++
	}
	if _, ok := timeline(frames, events); !ok {
		return nil
	}
	return report
}
