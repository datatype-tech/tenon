package main

import (
	"context"
	"slices"
)

const maxBenchmarkPlans = 20

/** Each result belongs to the plan at the same position in the immutable request.
 * A rejected run has a phase but no measurements. Unstarted plans have no result.
 */
type seriesSample struct {
	Phase  string       `json:"phase"`
	Device *measurement `json:"device,omitempty"`
}

/** Validate the entire selection before launching even the native baseline. */
func (c *controller) checkedBenchmark(b benchRequest, file string) (benchRequest, error) {
	if b.Device == nil && b.Series == nil {
		return b, nil
	}
	if b.Series != nil && (b.Device != nil || len(b.Series) < 2 || len(b.Series) > maxBenchmarkPlans) {
		return benchRequest{}, badChoice
	}
	plans := slices.Clone(b.Series)
	b.Series = plans
	if b.Device != nil {
		plan := *b.Device
		b.Device = &plan
		plans = []devicePlan{plan}
	}
	b.checks = make(map[devicePlan]*deviceResult, len(plans))
	seen := make(map[devicePlan]bool, len(plans))
	for _, p := range plans {
		verified := c.tested[deviceKey{b.Game, p}]
		if _, err := b.arguments(&p); err != nil || verified == nil {
			return benchRequest{}, badChoice
		}
		b.checks[p] = verified
		p.Width = p.output().Width
		if seen[p] {
			return benchRequest{}, badChoice
		}
		seen[p] = true
	}
	if !c.adapterReady(file) {
		return benchRequest{}, badChoice
	}
	return b, nil
}

/** Never mix driver revisions in a comparison, even after a successful device check. */
func comparison(native, sample *measurement, phase string) seriesSample {
	if sample != nil && native.Adapter != sample.Adapter {
		return seriesSample{Phase: "mismatch"}
	}
	return seriesSample{Phase: phase, Device: sample}
}

/** Reuse one native run. A rejected mode can be skipped, but stop if the environment changes.
 * The worker owns the controller lock at entry and return. Drop it during each game process.
 */
func (c *controller) runSeries(ctx context.Context, sample func(*devicePlan) (*measurement, string)) string {
	report := &c.bench
	report.Phase = "device"
	outcome := "done"
	for i := range report.Settings.Series {
		plan := report.Settings.Series[i]
		c.Unlock()
		other, status := sample(&plan)
		c.Lock()
		if ctx.Err() != nil {
			return "stopped"
		}
		row := comparison(report.Native, other, status)
		report.Rows = append(report.Rows, row)
		switch row.Phase {
		case "done":
		case "unsupported", "invalid":
			outcome = "partial"
		default:
			return row.Phase
		}
	}
	return outcome
}
