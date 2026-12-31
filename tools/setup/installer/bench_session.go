package main

import (
	"context"
	"encoding/json"
	"runtime"
)

/** The launcher accepts no command lines, timing files, working directories or environment overrides. */
type benchRequest struct {
	checks   map[devicePlan]*deviceResult
	Game     string       `json:"game"`
	Language string       `json:"language"`
	Width    int          `json:"width,omitempty"`
	Height   int          `json:"height"`
	Device   *devicePlan  `json:"device,omitempty"`
	Series   []devicePlan `json:"series,omitempty"`
}

type benchReport struct {
	ID       uint64         `json:"id"`
	Phase    string         `json:"phase"`
	Platform string         `json:"platform"`
	Rows     []seriesSample `json:"rows,omitempty"`
	Settings benchRequest   `json:"settings"`
	Warmup   int            `json:"warmup"`
	Stride   int            `json:"stride"`
	Native   *measurement   `json:"native,omitempty"`
	Device   *measurement   `json:"device,omitempty"`
}

func (r benchReport) active() bool {
	return r.Phase == "native" || r.Phase == "device" || r.Phase == "stopping"
}

func (c *controller) benchAction(action string, dec *json.Decoder) (any, error) {
	if action == "benchmark" {
		var request benchRequest
		if !readRequest(dec, &request) {
			return nil, badChoice
		}
		return c.startBenchmark(request)
	}
	var input struct {
		ID uint64 `json:"id"`
	}
	if !readRequest(dec, &input) {
		return nil, badChoice
	}
	c.Lock()
	defer c.Unlock()
	if input.ID != c.bench.ID && (input.ID != 0 || action != "benchmark-status") {
		return nil, badChoice
	}
	if action == "benchmark-stop" {
		if input.ID == 0 {
			return nil, badChoice
		}
		if c.bench.active() && c.cancel != nil {
			c.bench.Phase = "stopping"
			c.cancel()
		}
	}
	return c.bench, nil
}

/** Reserve the play slot through all measurements. A second tab can observe the same run. */
func (c *controller) startBenchmark(b benchRequest) (benchReport, error) {
	var empty benchReport
	if !c.library || gameFolder(b.Game) == "" || (b.Language != "en" && b.Language != "zh") {
		return empty, badChoice
	}
	if !b.output().allowed(true) {
		return empty, badChoice
	}
	c.Lock()
	defer c.Unlock()
	if c.cancel != nil || c.module.picking {
		return empty, inflight
	}
	for _, state := range c.players {
		if state == "running" {
			return empty, inflight
		}
	}
	file, err := c.application(b.Game)
	if err != nil {
		return empty, err
	}
	b, err = c.checkedBenchmark(b, file)
	if err != nil {
		return empty, err
	}
	ctx, cancel := context.WithCancel(withAdapter(context.Background(), c.module.choice))
	c.cancel = cancel
	c.bench = benchReport{ID: c.bench.ID + 1, Phase: "native", Settings: b,
		Platform: runtime.GOOS, Warmup: warmFrames, Stride: benchStride}
	go c.runBenchmark(ctx, file, b)
	return c.bench, nil
}

/** Retain a successful native pass when the optional comparison fails or the user stops it. */
func (c *controller) runBenchmark(ctx context.Context, file string, b benchRequest) {
	baseline, phase := b.sample(ctx, file, nil)
	c.Lock()
	defer c.Unlock()
	if ctx.Err() == nil {
		c.bench.Native = baseline
	}
	if ctx.Err() == nil && baseline != nil && b.Device != nil {
		c.bench.Phase = "device"
		c.Unlock()
		other, status := b.sample(ctx, file, b.Device)
		c.Lock()
		if ctx.Err() == nil {
			row := comparison(baseline, other, status)
			phase, c.bench.Device = row.Phase, row.Device
		}
	}
	if ctx.Err() == nil && baseline != nil && b.Series != nil {
		phase = c.runSeries(ctx, func(p *devicePlan) (*measurement, string) {
			return b.sample(ctx, file, p)
		})
	}
	if ctx.Err() != nil {
		phase = "stopped"
	}
	c.bench.Phase = phase
	c.cancel()
	c.cancel = nil
}
