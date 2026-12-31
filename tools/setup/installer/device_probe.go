package main

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"time"
)

/** Keep draining the child after the diagnostic limit to avoid blocking on a full pipe. */
type probeLog struct{ data bytes.Buffer }

func (p *probeLog) Write(b []byte) (int, error) {
	if n := 64*1024 - p.data.Len(); n > 0 {
		p.data.Write(b[:min(len(b), n)])
	}
	return len(b), nil
}

/** Initialize the requested mode in isolation and optionally check actual renders.
 * Explicit Reflex modes require the windowed test because a headless probe has no swapchain.
 */
func probeDevice(ctx context.Context, file string, plan devicePlan, args []string, render bool) deviceResult {
	temp, err := os.MkdirTemp("", "Tenon-Device-")
	if err != nil {
		return deviceResult{Status: "failed"}
	}
	defer os.RemoveAll(temp)
	headless := args
	if plan.checkLatency() {
		initial := plan
		initial.Reflex = "off"
		headless, err = initial.arguments()
		if err != nil {
			return deviceResult{Status: "conflict"}
		}
	}
	cmd := exec.CommandContext(ctx, file, append(headless, "--dlss-info", "--headless", "--no-audio")...)
	cmd.Dir = temp
	cmd.Env = append(cmd.Environ(), "TENON_NGX_TRACE=1")
	fromContext(ctx).configure(cmd)
	cmd.WaitDelay = time.Second
	quiet(cmd)
	var log probeLog
	cmd.Stdout = &log
	cmd.Stderr = &log
	err = cmd.Run()
	if ctx.Err() != nil {
		return deviceResult{Status: "timeout"}
	}
	if cmd.ProcessState == nil || err != nil && cmd.ProcessState.ExitCode() == 0 {
		return deviceResult{Status: "failed"}
	}
	result := plan.report(log.data.String(), cmd.ProcessState.ExitCode())
	if (render || plan.checkLatency()) && result.Status == "ready" {
		result = plan.probeWindow(ctx, file, temp, result)
	}
	return result
}

/** Serialize checks without holding the controller lock during driver startup. */
func (c *controller) probeGame(name string, p *devicePlan, render bool) (deviceResult, error) {
	if !c.library || p == nil || gameFolder(name) == "" {
		return deviceResult{}, badChoice
	}
	args, err := p.arguments()
	if err != nil {
		return deviceResult{}, err
	}
	file, err := c.application(name)
	if err != nil {
		return deviceResult{}, err
	}
	c.Lock()
	if c.cancel != nil || c.module.picking || c.players[name] == "running" {
		c.Unlock()
		return deviceResult{}, inflight
	}
	if !c.adapterReady(file) {
		delete(c.tested, deviceKey{name, *p})
		c.Unlock()
		return deviceResult{Status: "missing"}, nil
	}
	ctx, cancel := context.WithTimeout(withAdapter(context.Background(), c.module.choice), 24*time.Second)
	c.cancel = cancel
	key := deviceKey{name, *p}
	delete(c.tested, key)
	c.Unlock()

	result := probeDevice(ctx, file, *p, args, render)
	cancel()
	c.Lock()
	defer c.Unlock()
	c.cancel = nil
	if result.Status == "ready" {
		if c.tested == nil {
			c.tested = make(map[deviceKey]*deviceResult)
		}
		c.tested[key] = result.receipt()
	}
	return result, nil
}
