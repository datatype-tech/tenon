package main

import (
	"context"
	"encoding/json"
)

/** Validate an explicit list of installed optional groups.
 * @param before Exact set from the current package receipt.
 * @param requested Never infer additional removals from dependencies.
 */
func (a *archive) remainingGroups(before map[string]bool, requested []string) (map[string]bool, error) {
	selected, groups, err := changeTitles(before, requested, false)
	if err != nil || len(requested) == 0 || !selected["editor"] ||
		len(groups) != len(requested) && len(a.titleSizes()) != len(games) {
		return nil, badChoice
	}
	for _, key := range groups {
		if !selected[key] || key != "games" && key != "bid" && key != "engine" {
			return nil, badChoice
		}
		if key == "games" {
			setTitles(selected, nil)
		}
		delete(selected, key)
	}
	if selected["bid"] && !selected["engine"] {
		return nil, badChoice
	}
	return selected, nil
}

/** Build a transaction solely from the archive's own index. The old receipt and all
 * removed files travel together into a new recovery folder on the same volume.
 */
func (a *archive) removalPlan(q quote, requested []string) (*transition, error) {
	keep, err := a.remainingGroups(q.Selected, requested)
	if err != nil {
		return nil, err
	}
	p := &transition{previous: *a, origin: q, target: q, removal: true}
	p.target.Selected = keep
	before, after := a.index.selected(q.Selected), a.index.selected(keep)
	for _, e := range before.Files {
		if includes(keep, e) {
			continue
		}
		p.retired = append(p.retired, e)
		p.target.Size -= e.Bytes
		p.info.Recovery += e.Bytes
	}
	raw, err := json.Marshal(before)
	if err != nil || len(p.retired) == 0 {
		return nil, damaged
	}
	p.info.token = checksum(raw)
	p.receipt, err = json.Marshal(after)
	if err != nil || len(p.receipt) > 16<<20 {
		return nil, damaged
	}
	return p, nil
}

/** Reuse upgrade's exclusive lock, full scan, receipt-last publication and recovery check.
 * @param update Reports cancellable verification until the commit becomes indivisible.
 */
func (a *archive) removeGroups(ctx context.Context, q quote, requested []string, update func(progress)) (progress, error) {
	p, err := a.removalPlan(q, requested)
	if err != nil {
		return progress{Path: q.Path}, err
	}
	translate := func(s progress) progress {
		s.Upgrade = nil
		switch s.Phase {
		case "upgradeCheck", "verify":
			s.Phase = "rescan"
		case "upgraded":
			s.Phase = "removed"
			s.Removed = len(p.retired)
			s.RecoveryBytes = p.info.Recovery
		}
		return s
	}
	result, err := a.upgrade(ctx, p, machine{}, true, func(s progress) { update(translate(s)) })
	return translate(result), err
}
