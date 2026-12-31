package main

import (
	"context"
	"encoding/json"
	"net/http"
)

/** Keep recordings separate from timing reports because readback changes frame costs. */
type captureRequest struct {
	benchRequest
	Software  bool `json:"software"`
	Reference bool `json:"reference,omitempty"`
	grid      *replayPlan
}

type captureReport struct {
	ID        uint64         `json:"id"`
	Phase     string         `json:"phase"`
	Settings  captureRequest `json:"settings"`
	Native    *capturePass   `json:"native,omitempty"`
	Device    *capturePass   `json:"device,omitempty"`
	Reference *capturePass   `json:"reference,omitempty"`
}

func (r captureReport) active() bool {
	return r.Phase == "native" || r.Phase == "device" || r.Phase == "reference" || r.Phase == "stopping"
}

/** Serve only the exact run that was selected. A stale tab cannot receive a different archive. */
func (c *controller) frameFile(w http.ResponseWriter, dec *json.Decoder) {
	var req struct {
		ID   uint64 `json:"id"`
		Pass string `json:"pass"`
	}
	if !readRequest(dec, &req) || req.ID == 0 || (req.Pass != "native" && req.Pass != "device" && req.Pass != "reference") {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	c.Lock()
	run := c.capture
	c.Unlock()
	take := run.Native
	if req.Pass == "device" {
		take = run.Device
	} else if req.Pass == "reference" {
		take = run.Reference
	}
	if req.ID != run.ID || take == nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", "attachment; filename=Tenon-"+run.Settings.Game+"-"+req.Pass+".zip")
	_, _ = w.Write(take.data)
}

func (c *controller) frameAction(action string, dec *json.Decoder) (any, error) {
	if action == "capture" {
		var request captureRequest
		if !readRequest(dec, &request) {
			return nil, badChoice
		}
		return c.startCapture(request)
	}
	var req struct {
		ID uint64 `json:"id"`
	}
	if !readRequest(dec, &req) {
		return nil, badChoice
	}
	c.Lock()
	defer c.Unlock()
	if (req.ID != 0 && req.ID != c.capture.ID) || (req.ID == 0 && action == "capture-stop") {
		return nil, badChoice
	}
	if action == "capture-stop" && c.capture.active() && c.cancel != nil {
		c.capture.Phase = "stopping"
		c.cancel()
	}
	return c.capture, nil
}

/** Own the same exclusive slot as a benchmark, game or adapter check. */
func (c *controller) startCapture(req captureRequest) (captureReport, error) {
	var empty captureReport
	if !c.library || gameFolder(req.Game) == "" || (req.Language != "en" && req.Language != "zh") ||
		!req.output().allowed(true) || req.output().Width > 1920 || req.Height > 1080 ||
		req.Series != nil || (req.Software && req.Device != nil) || (req.Reference && !req.canReplay()) {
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
	file, err := c.application(req.Game)
	if err != nil {
		return empty, err
	}
	req.benchRequest, err = c.checkedBenchmark(req.benchRequest, file)
	if err != nil {
		return empty, err
	}
	ctx, cancel := context.WithCancel(withAdapter(context.Background(), c.module.choice))
	c.cancel = cancel
	c.capture = captureReport{ID: c.capture.ID + 1, Phase: "native", Settings: req}
	go c.recordFrames(ctx, file, req)
	return c.capture, nil
}

/** Publish each pass separately. Cancellation keeps every previously completed archive. */
func (c *controller) recordFrames(ctx context.Context, file string, req captureRequest) {
	base, phase := req.take(ctx, file, nil)
	c.Lock()
	defer c.Unlock()
	if ctx.Err() == nil {
		c.capture.Native = base
	}
	if ctx.Err() == nil && base != nil && req.Device != nil {
		c.capture.Phase = "device"
		c.Unlock()
		other, status := req.take(ctx, file, req.Device)
		c.Lock()
		if ctx.Err() == nil {
			phase = status
			if other != nil && base.Adapter != other.Adapter {
				phase = "mismatch"
			} else {
				c.capture.Device = other
			}
		}
	}
	if ctx.Err() == nil && req.Reference && c.capture.Device != nil {
		req.grid = c.capture.Device.plan
		phase = "unaligned"
		if req.grid != nil {
			c.capture.Phase = "reference"
			c.Unlock()
			take, status := req.take(ctx, file, nil)
			c.Lock()
			if ctx.Err() == nil {
				phase = status
				if take != nil && take.Adapter != base.Adapter {
					phase = "mismatch"
				} else {
					c.capture.Reference = take
				}
			}
		}
	}
	if ctx.Err() != nil {
		phase = "stopped"
	}
	c.capture.Phase = phase
	c.cancel()
	c.cancel = nil
}
