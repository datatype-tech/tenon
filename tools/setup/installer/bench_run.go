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

const benchLimit = 3 * time.Minute

/** Use the same fixed-step pilot and presentation path for both passes.
 * Native resolution has no reconstruction, interpolation or application frame limiter.
 */
func (b benchRequest) arguments(p *devicePlan) ([]string, error) {
	if !b.output().allowed(true) {
		return nil, badChoice
	}
	args := []string{"--renderer", "vulkan", "--present", "vulkan", "--no-audio", "--demo", "--fx", "2",
		"--lang", b.Language, "--ticks", strconv.Itoa(benchFrames * benchStride), "--stride", strconv.Itoa(benchStride),
		"--save-dir", ".", "--trace", "run.json", "--profile"}
	if p == nil {
		return append(args, "--width", strconv.Itoa(b.output().Width), "--height", strconv.Itoa(b.Height),
			"--dlss", "off", "--frame-generation", "off", "--rays", "native", "--aa", "off"), nil
	}
	extra, err := p.arguments()
	if err != nil || p.output() != b.output() {
		return nil, badChoice
	}
	return append(args, extra...), nil
}

/** Launch only the resolved game and keep the pilot, trace and save state out of the user's profile. */
func (b benchRequest) sample(ctx context.Context, file string, p *devicePlan) (*measurement, string) {
	args, err := b.arguments(p)
	if err != nil || p != nil && fromContext(ctx).state(file) != "present" {
		return nil, "missing"
	}
	folder, err := os.MkdirTemp("", "Tenon-Benchmark-")
	if err != nil {
		return nil, "failed"
	}
	defer os.RemoveAll(folder)
	job, cancel := context.WithTimeout(ctx, benchLimit)
	defer cancel()
	cmd := exec.CommandContext(job, file, args...)
	cmd.Dir = folder
	cmd.Env = append(cmd.Environ(), "TENON_NGX_TRACE=1")
	if p != nil {
		fromContext(ctx).configure(cmd)
	}
	cmd.WaitDelay = time.Second
	gameWindow(cmd)
	var log probeLog
	cmd.Stdout = &log
	cmd.Stderr = &log
	err = cmd.Run()
	if job.Err() == context.DeadlineExceeded {
		return nil, "timeout"
	}
	if err != nil {
		if cmd.ProcessState != nil && cmd.ProcessState.ExitCode() == 77 {
			return nil, "unsupported"
		}
		return nil, "failed"
	}
	output := log.data.String()
	adapter, ok := adapterFrom(output)
	if !ok {
		return nil, "invalid"
	}
	test := strings.Contains(output, "TEST ONLY |")
	var initial *deviceResult
	if p != nil {
		initial = b.checks[*p]
		resolved, phase := b.resolveBenchmark(*p, output, adapter)
		if resolved == nil {
			return nil, phase
		}
		p, test = resolved, initial.Test
	}
	doc, err := readBenchmark(filepath.Join(folder, "run.json"))
	if err != nil {
		return nil, "invalid"
	}
	result, err := doc.checkedMeasurement(b.output(), p, initial)
	if err != nil {
		return nil, "invalid"
	}
	result.Adapter = adapter
	result.Test = test
	return result, "done"
}
