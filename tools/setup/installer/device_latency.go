package main

import (
	"context"
	"os/exec"
	"path/filepath"
	"strconv"
	"time"
)

const latencyFrames = 3

func (p devicePlan) checkLatency() bool {
	return p.Reflex == "on" || p.Reflex == "boost"
}

/** Enforce explicitly requested mode and monotonic real-frame IDs. Delayed driver timing
 * reports are optional. Missing feedback does not imply a zero latency.
 */
func (p devicePlan) latencyMatches(doc *benchTrace, frames []renderFrame) bool {
	if p.Reflex == "" || p.Reflex == "auto" {
		return true
	}
	if doc.Reflex != p.Reflex {
		return false
	}
	last := 0
	for _, f := range frames {
		if f.Reflex != p.Reflex || (p.checkLatency() && f.NVPresent <= last) || (p.Reflex == "off" && f.NVPresent != 0) {
			return false
		}
		last = f.NVPresent
	}
	return true
}

/** Exercise the real swapchain using the checked options in the same private directory. */
func (p devicePlan) probeWindow(ctx context.Context, file, temp string, result deviceResult) deviceResult {
	args, err := p.arguments()
	if err != nil {
		return deviceResult{Status: "conflict"}
	}
	args = append(args, "--renderer", "vulkan", "--present", "vulkan", "--no-audio", "--demo",
		"--ticks", strconv.Itoa(latencyFrames*benchStride), "--stride", strconv.Itoa(benchStride),
		"--trace", "window.json", "--profile", "--save-dir", ".")
	adapter := fromContext(ctx)
	if (adapter.path != "" || adapter.features != nil) && adapter.state(file) != "present" {
		return deviceResult{Status: "missing"}
	}
	cmd := exec.CommandContext(ctx, file, args...)
	cmd.Dir = temp
	cmd.Env = append(cmd.Environ(), "TENON_NGX_TRACE=1")
	adapter.configure(cmd)
	cmd.WaitDelay = time.Second
	gameWindow(cmd)
	var log probeLog
	cmd.Stdout = &log
	cmd.Stderr = &log
	err = cmd.Run()
	if ctx.Err() != nil {
		result.Status = "timeout"
		return result
	}
	if err == nil {
		doc, readErr := readBenchmark(filepath.Join(temp, "window.json"))
		if readErr == nil {
			if report := p.verifyWindow(&doc, log.data.String(), result); report != nil {
				result.Window = report
				result.Revision = report.Revision
				result.Reflex = report.Reflex
				return result
			}
		}
	}
	result.Status = "window"
	if p.checkLatency() {
		result.Status = "reflex"
	}
	return result
}
