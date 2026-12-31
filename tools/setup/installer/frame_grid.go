package main

import (
	"crypto/sha256"
	"fmt"
	"strconv"
	"strings"
)

/** The reference is a native replay, sampled on the 60 Hz simulation clock. */
type gameGrid struct {
	Channel, Source string
	Scale, SPP      int
}

type replayPlan struct {
	grid  gameGrid
	ticks []int
}

func (r captureRequest) canReplay() bool {
	if r.Device == nil || r.Software {
		return false
	}
	switch r.Device.Frames {
	case "2x", "3x", "4x", "5x", "6x":
		return true
	}
	return false
}

/** Choose enough integer ticks to reach each intermediate phase without rounding. */
func (r captureRequest) step() int {
	if r.Reference && r.Device != nil {
		switch r.Device.Frames {
		case "4x":
			return 4
		case "5x":
			return 5
		}
	}
	return captureStride
}

/** Read the validated source manifest. No client-supplied digest or tick list is accepted. */
func (r captureRequest) replay(data []byte, m captureManifest) *replayPlan {
	step := r.step()
	if !r.canReplay() || m.DemoStep != step || m.SamplingHz != 60/step || m.Generated <= 0 {
		return nil
	}
	plan := &replayPlan{grid: gameGrid{
		Channel: "game", Source: fmt.Sprintf("%x", sha256.Sum256(data)), Scale: step, SPP: 1,
	}}
	last := -1
	inserted := false
	for _, item := range m.Items {
		at := item.Index * step
		if item.Slot != 0 {
			count := item.Slots + 1
			if count != int(r.Device.Frames[0]-'0') || step*item.Slot%count != 0 {
				return nil
			}
			inserted = true
			at += step*item.Slot/count - step
		}
		if at <= last {
			return nil
		}
		plan.ticks = append(plan.ticks, at)
		last = at
	}
	if !inserted || last != (captureFrames-1)*step || plan.ticks[0] != 0 {
		return nil
	}
	return plan
}

func (p replayPlan) argument() string {
	keys := make([]string, len(p.ticks))
	for i, tick := range p.ticks {
		keys[i] = strconv.Itoa(tick)
	}
	return p.grid.Source + ":" + strings.Join(keys, ",")
}

/** Reject incomplete or unrelated references before exposing anything to the viewer. */
func (p replayPlan) matches(m captureManifest) bool {
	if m.Version != 2 || m.Grid == nil || *m.Grid != p.grid || m.SamplingHz != 60 || m.DemoStep != p.grid.Scale ||
		m.Rendered != 1+(captureFrames-1)*p.grid.Scale || m.Generated != 0 || m.Backend != "compute" ||
		m.Images != "rendered" || m.Stride != 1 || len(m.Items) != len(p.ticks) || len(m.Items)*m.Width*m.Height > 16<<20 {
		return false
	}
	size := fmt.Sprintf("%dx%d", m.Width, m.Height)
	for i, row := range m.Items {
		if row.Index != p.ticks[i] || row.Source != "rendered" || row.Slot != 0 || row.Slots != 0 ||
			row.File != fmt.Sprintf("frame_%06d.png", row.Index) || row.Input == nil || *row.Input != size {
			return false
		}
	}
	return true
}
