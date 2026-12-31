package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
)

/** Expanding a checked installation is additive. No previously installed group can be deselected. */
func additionalGroups(before map[string]bool, requested []string, m machine) (map[string]bool, error) {
	selected, groups, err := changeTitles(before, requested, true)
	if err != nil || len(requested) == 0 || !selected["editor"] || len(groups) < len(requested) && len(m.Titles) != len(games) {
		return nil, badChoice
	}
	for _, group := range groups {
		if group == "games" && partialGames(selected) {
			clearTitles(selected)
			continue
		}
		if selected[group] || group != "games" && group != "bid" && group != "engine" {
			return nil, badChoice
		}
		if group == "engine" && !m.Available || group == "bid" && (m.BidDisabled || !m.Available) {
			return nil, badChoice
		}
		selected[group] = true
	}
	if selected["bid"] && !selected["engine"] {
		return nil, badChoice
	}
	return selected, nil
}

/** Hold the same maintenance lock as file repair. The current package must match the old receipt. */
func (a *archive) extend(ctx context.Context, q quote, requested []string, m machine,
	update func(progress)) (progress, error) {
	state := progress{Phase: "rescan", Path: q.Path}
	selected, err := additionalGroups(q.Selected, requested, m)
	if err != nil {
		return state, err
	}
	root, err := os.OpenRoot(q.Path)
	if err != nil {
		return state, badPath
	}
	defer root.Close()
	if err = root.Mkdir(maintenanceLock, 0700); err != nil {
		if os.IsExist(err) {
			return state, inflight
		}
		return state, err
	}
	defer root.Remove(maintenanceLock)
	if !a.sameInstallation(root, q) {
		return state, changed
	}
	state, err = a.verify(ctx, q, func(p progress) { p.Phase = "rescan"; update(p) })
	if err != nil {
		return state, err
	}
	state = progress{Phase: "adding", Path: q.Path}
	next := quote{Path: q.Path, Selected: selected}
	list := a.index.selected(selected)
	var pending []entry
	var work []replacement
	for _, e := range list.Files {
		next.Size += e.Bytes
		if includes(q.Selected, e) {
			continue
		}
		name, err := filepath.Localize(e.Path)
		if err != nil {
			return state, damaged
		}
		if existing, err := repairTarget(root, name); err != nil || existing != nil {
			state.First = e.Path
			return state, componentConflict
		}
		pending = append(pending, e)
		work = append(work, replacement{name: name})
		state.Total += e.Bytes
	}
	receipt, err := json.Marshal(list)
	if err != nil || len(receipt) > 16<<20 {
		return state, damaged
	}
	before, err := repairTarget(root, receiptName)
	if err != nil || before == nil {
		return state, changed
	}
	work = append(work, replacement{name: receiptName, before: before})
	free, err := capacity(q.Path)
	if err != nil {
		return state, err
	}
	if free < state.Total+diskReserve {
		return state, noSpace
	}
	stage := ".tenon-ready-" + rand.Text()
	if err = root.Mkdir(stage, 0700); err != nil {
		return state, err
	}
	defer root.RemoveAll(stage)
	if err = a.prepareFiles(ctx, root, stage, pending, &state, update); err != nil {
		return state, err
	}
	if err = root.WriteFile(filepath.Join(stage, receiptName), receipt, 0600); err != nil {
		return state, err
	}
	if !a.sameInstallation(root, q) {
		return state, changed
	}
	state.Phase = "commit"
	update(state)
	if ctx.Err() != nil {
		return state, stopped
	}
	backup := "Tenon-Recovery-" + rand.Text()[:12]
	if err = root.Mkdir(backup, 0700); err != nil {
		return state, err
	}
	err = publishRepairs(root, stage, backup, work, func() error {
		if !a.sameInstallation(root, next) {
			return changed
		}
		final, err := a.verify(context.WithoutCancel(ctx), next, func(progress) {})
		if err != nil {
			return changed
		}
		final.Phase = "added"
		state = final
		return nil
	})
	if errors.Is(err, restoreFailed) {
		state.Backup = filepath.Join(q.Path, backup)
	} else {
		root.RemoveAll(backup)
	}
	return state, err
}

const maintenanceLock = ".tenon-repair.lock"

var componentConflict = errors.New("componentConflict")

/** Recheck both the directory identity and its package receipt after staging. */
func (a *archive) sameInstallation(root *os.Root, q quote) bool {
	latest, err := a.installed(q.Path)
	bound, localErr := root.Stat(".")
	now, statErr := os.Lstat(q.Path)
	return err == nil && maps.Equal(latest.Selected, q.Selected) && localErr == nil && statErr == nil &&
		os.SameFile(bound, now)
}
