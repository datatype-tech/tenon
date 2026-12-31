package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

/** A batch cannot start with an unchecked mode, repeated plan or inconsistent output. */
func TestSeriesValidation(t *testing.T) {
	module := filepath.Join(t.TempDir(), "adapter")
	if err := os.WriteFile(module, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("TENON_NGX_MODULE_PATH", module)
	a, b := *samplePlan(), *samplePlan()
	b.Mode = "performance"
	input := benchRequest{Game: "flux", Language: "en", Height: 540, Series: []devicePlan{a, b}}
	c := &controller{tested: make(map[deviceKey]*deviceResult)}
	validate := func(request benchRequest, accept bool) benchRequest {
		t.Helper()
		copy, err := c.checkedBenchmark(request, module)
		if (err == nil) != accept {
			t.Fatal(request, err)
		}
		return copy
	}
	c.tested[deviceKey{"flux", a}] = &deviceResult{Status: "ready"}
	c.tested[deviceKey{"relay", b}] = &deviceResult{Status: "ready"}
	validate(input, false)
	c.tested[deviceKey{"flux", b}] = &deviceResult{Status: "ready"}
	copy := validate(input, true)
	input.Series[0].Mode = "quality"
	if copy.Series[0] != a {
		t.Fatal("selection changed after validation")
	}
	input = copy
	input.Device = &a
	validate(input, false)
	input.Device = nil
	alias, wrong := a, a
	alias.Width = 960
	wrong.Height = 720
	c.tested[deviceKey{"flux", alias}] = &deviceResult{Status: "ready"}
	c.tested[deviceKey{"flux", wrong}] = &deviceResult{Status: "ready"}
	for _, selection := range [][]devicePlan{{}, {b}, {a, a}, {a, alias}, {a, wrong}, {a, b, {}}} {
		input.Series = selection
		validate(input, false)
	}
	input.Series = nil
	for _, mode := range []string{"quality", "balanced", "performance", "ultra-performance", "dlaa"} {
		for _, frames := range []string{"off", "2x", "3x", "4x"} {
			p := a
			p.Mode, p.Frames = mode, frames
			c.tested[deviceKey{"flux", p}] = &deviceResult{Status: "ready"}
			input.Series = append(input.Series, p)
		}
	}
	validate(input, true)
	more := b
	more.Frames = "5x"
	c.tested[deviceKey{"flux", more}] = &deviceResult{Status: "ready"}
	input.Series = append(input.Series, more)
	validate(input, false)
}

/** Poll and stop between passes, keeping valid earlier rows and the shared baseline. */
func TestSeriesProgress(t *testing.T) {
	for _, test := range []struct {
		outcome, phase string
		count          int
	}{
		{"done", "done", 3}, {"unsupported", "partial", 3}, {"invalid", "partial", 3},
		{"timeout", "timeout", 2}, {"mismatch", "mismatch", 2}, {"missing", "missing", 2},
		{"failed", "failed", 2}, {"stop", "stopped", 1},
	} {
		t.Run(test.outcome, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			plans := []devicePlan{{Mode: "quality"}, {Mode: "balanced"}, {Mode: "performance"}}
			c := &controller{cancel: cancel, library: true}
			baseline := &measurement{Adapter: renderDevice{Driver: "123"}}
			c.bench = benchReport{ID: 7, Phase: "native", Native: baseline, Settings: benchRequest{Series: plans}}
			c.Lock()
			phase := c.runSeries(ctx, func(plan *devicePlan) (*measurement, string) {
				report, err := benchCall(c, "benchmark-status", "{}")
				if err != nil || report.Phase != "device" || plan.Mode != plans[len(report.Rows)].Mode {
					t.Fatal(report, plan, err)
				}
				if _, err = json.Marshal(report); err != nil {
					t.Fatal(err)
				}
				if len(report.Rows) == 1 {
					switch test.outcome {
					case "stop":
						if _, err = benchCall(c, "benchmark-stop", `{"id":7}`); err != nil {
							t.Fatal(err)
						}
					case "mismatch":
						return &measurement{Adapter: renderDevice{Driver: "124"}}, "done"
					case "done":
					default:
						return nil, test.outcome
					}
				}
				return &measurement{Adapter: baseline.Adapter}, "done"
			})
			c.Unlock()
			rows := c.bench.Rows
			if phase != test.phase || len(rows) != test.count || c.bench.Native != baseline || rows[0].Device == nil {
				t.Fatal(phase, rows)
			}
			for _, row := range rows {
				if (row.Phase == "done") != (row.Device != nil) {
					t.Fatal(row)
				}
			}
		})
	}
}
