package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const captureFrames = 16
const captureStride = 6

type capturePass struct {
	plan      *replayPlan
	data      []byte
	Adapter   renderDevice `json:"adapter"`
	Test      bool         `json:"test"`
	Bytes     int          `json:"bytes"`
	Images    int          `json:"images"`
	Generated int          `json:"generated"`
}

/** Use a separate fixed demo for images. The engine chooses its own bounded sampling stride. */
func (r captureRequest) argumentsFor(p *devicePlan) ([]string, error) {
	size := r.output()
	if !size.allowed(true) || size.Width > 1920 || size.Height > 1080 {
		return nil, badChoice
	}
	args := []string{"--demo", "--no-audio", "--fx", "2", "--lang", r.Language, "--save-dir", ".",
		"--ticks", strconv.Itoa(captureFrames * r.step()), "--stride", strconv.Itoa(r.step()),
		"--frames-zip", "review.zip"}
	if r.grid != nil {
		if p != nil || !r.Reference || !r.canReplay() {
			return nil, badChoice
		}
		args = append(args, "--frame-grid", r.grid.argument())
	}
	if r.Software {
		if p != nil {
			return nil, badChoice
		}
		args = append(args, "--headless", "--renderer", "software", "--capture", "end.png")
	} else {
		args = append(args, "--window", "--renderer", "vulkan", "--present", "vulkan")
	}
	if p != nil {
		extra, err := p.arguments()
		if err != nil || p.output() != size {
			return nil, badChoice
		}
		return append(args, extra...), nil
	}
	return append(args, "--width", strconv.Itoa(size.Width), "--height", strconv.Itoa(size.Height),
		"--dlss", "off", "--frame-generation", "off", "--rays", "native", "--aa", "off"), nil
}

func (r captureRequest) take(ctx context.Context, file string, p *devicePlan) (*capturePass, string) {
	args, err := r.argumentsFor(p)
	if err != nil || p != nil && fromContext(ctx).state(file) != "present" {
		return nil, "missing"
	}
	dir, err := os.MkdirTemp("", "Tenon-Frames-")
	if err != nil {
		return nil, "failed"
	}
	defer os.RemoveAll(dir)
	job, cancel := context.WithTimeout(ctx, benchLimit)
	defer cancel()
	cmd := exec.CommandContext(job, file, args...)
	cmd.Dir = dir
	cmd.Env = append(cmd.Environ(), "TENON_NGX_TRACE=1")
	if p != nil {
		fromContext(ctx).configure(cmd)
	}
	cmd.WaitDelay = time.Second
	gameWindow(cmd)
	var log probeLog
	cmd.Stdout, cmd.Stderr = &log, &log
	if err = cmd.Run(); err != nil {
		if job.Err() == context.DeadlineExceeded {
			return nil, "timeout"
		}
		if cmd.ProcessState != nil && cmd.ProcessState.ExitCode() == 77 {
			return nil, "unsupported"
		}
		return nil, "failed"
	}
	output := log.data.String()
	adapter, ok := adapterFrom(output)
	if !r.Software && !ok {
		return nil, "invalid"
	}
	if p != nil {
		if _, status := r.resolveBenchmark(*p, output, adapter); status != "" {
			return nil, status
		}
	}
	take := r.loadArchive(filepath.Join(dir, "review.zip"), p)
	if take == nil {
		return nil, "invalid"
	}
	take.Adapter = adapter
	take.Test = strings.Contains(output, "TEST ONLY |")
	return take, "done"
}
