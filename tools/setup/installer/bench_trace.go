package main

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"regexp"
	"strings"
)

const (
	warmFrames   = 16
	sampleFrames = 40
	benchFrames  = warmFrames + sampleFrames
	benchStride  = 2
	traceLimit   = 8 << 20
)

var (
	invalidTrace = errors.New("invalid benchmark trace")
	rendererLine = regexp.MustCompile(`^Tenon \| Vulkan compute RT \| ([^\x00-\x1f]{1,256})$`)
	adapterLine  = regexp.MustCompile(`^Tenon \| Vulkan adapter \| type=([0-4]) vendor=(0x[0-9a-fA-F]{4,8}) device=(0x[0-9a-fA-F]{4,8}) driver=(\d{1,10})$`)
)

/** Compare the device and driver reported by each process, including software adapters. */
type renderDevice struct {
	Name   string `json:"name"`
	Type   string `json:"type"`
	Vendor string `json:"vendor"`
	Device string `json:"device"`
	Driver string `json:"driver"`
}

func adapterFrom(log string) (renderDevice, bool) {
	var found renderDevice
	for _, line := range strings.Split(log, "\n") {
		line = strings.TrimSpace(line)
		if match := rendererLine.FindStringSubmatch(line); match != nil {
			if found.Name != "" {
				return renderDevice{}, false
			}
			found.Name = match[1]
		}
		if match := adapterLine.FindStringSubmatch(line); match != nil {
			if found.Type != "" {
				return renderDevice{}, false
			}
			found.Type, found.Vendor, found.Device, found.Driver = match[1], match[2], match[3], match[4]
		}
	}
	return found, found.Name != "" && found.Type != ""
}

/** Only timing, rendering and presentation records are consumed. Script or game data stays local. */
type traceEvent struct {
	Ph, Cat, Name string
	Args          renderFrame
}

type benchTrace struct {
	TraceEvents  []traceEvent
	Presentation string
	Reflex       string
	NVTiming     []latencyReport
	Pacing       pacingBatch
}

type renderFrame struct {
	DLSSResets                                                          int
	DLSSReset                                                           bool
	Jitter                                                              []float64
	Frame, StepBudget, Width, Height, Rays, Rows, FilmWidth, FilmHeight int
	Backend, Presentation, View, AA, DLSS, DLSSModel                    string
	DLSSTarget, DLSSFrame, FrameLimit, FrameMultiplier, FrameTarget     int
	Generated, TotalGenerated                                           int
	RayReconstruction                                                   bool
	Reflex                                                              string
	NVPresent                                                           int
	NVTiming                                                            []latencyReport
	Pacing                                                              pacingBatch
}

type pacingBatch struct {
	Source       string
	Lost, Errors int
	Presents     []presentEvent
	Display      []screenReport
}

type presentEvent struct {
	ID, Swap, Frame int
	Kind, Result    string
	StartUs         int64
}

/** Bound the input even if an interrupted or incompatible player left a partial trace. */
func readBenchmark(path string) (benchTrace, error) {
	var trace benchTrace
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > traceLimit {
		return trace, invalidTrace
	}
	f, err := os.Open(path)
	if err != nil {
		return trace, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, traceLimit+1))
	if err != nil || len(data) > traceLimit || json.Unmarshal(data, &trace) != nil {
		return benchTrace{}, invalidTrace
	}
	return trace, nil
}

/** Check the effective dimensions and features on every frame, including warm-up.
 * Dynamic resolution may change input size, never the requested display size.
 */
func (f renderFrame) matches(i int, output outputSize, p *devicePlan) bool {
	width, height := output.Width, output.Height
	if f.Frame != i || f.StepBudget != benchStride || f.Width != width || f.Height != height ||
		f.FilmWidth != width || f.FilmHeight != height || f.Presentation != "vulkan" || f.Backend != "compute" ||
		f.View != "beauty" || f.Rays < 1 || f.Rows < 1 || f.Rays > width || f.Rows > height {
		return false
	}
	if p == nil {
		return f.Rays == width && f.Rows == height && f.DLSS == "" && f.AA == "off" && !f.RayReconstruction &&
			f.FrameLimit == 0 && f.FrameMultiplier == 0 && f.DLSSFrame == 0 && f.Generated == 0
	}
	if p.output() != output {
		return false
	}
	mode := "dlss"
	if p.Mode == "dlaa" {
		if f.Rays != width || f.Rows != height {
			return false
		}
		mode = "dlaa"
	}
	if p.Rays {
		mode += "+rr"
	}
	if f.DLSS != p.Mode || f.DLSSModel != p.Model || f.AA != mode || f.RayReconstruction != p.Rays ||
		f.DLSSTarget != p.Target || f.DLSSFrame != i+1 || f.FrameTarget != p.Refresh {
		return false
	}
	if p.Frames == "off" {
		return f.FrameLimit == 0 && f.FrameMultiplier == 0 && f.Generated == 0
	}
	if f.FrameLimit < 2 || f.FrameLimit > 6 || f.FrameMultiplier < 1 || f.FrameMultiplier > f.FrameLimit ||
		f.Generated < 0 || f.Generated >= f.FrameMultiplier {
		return false
	}
	if p.Frames == "auto" {
		return true
	}
	if len(p.Frames) != 2 {
		return false
	}
	requested := int(p.Frames[0] - '0')
	return requested <= f.FrameLimit && (f.FrameMultiplier == 1 || f.FrameMultiplier == requested)
}
