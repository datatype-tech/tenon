package main

import (
	"context"
	"crypto/rand"
	"errors"
	"os"
	"path/filepath"
)

/** Check old content and reserve only paths owned by a supported release. Keep the receipt last.
 * @param publish Whether the caller has explicitly requested a filesystem transaction.
 */
func (a *archive) upgrade(ctx context.Context, p *transition, m machine, publish bool,
	update func(progress)) (progress, error) {
	q := p.offer(m)
	state := progress{Phase: "upgradeCheck", Path: q.Path, Total: p.origin.Size, Upgrade: &p.info}
	if q.Error != "" {
		return state, badChoice
	}
	root, err := os.OpenRoot(q.Path)
	if err != nil {
		return state, badPath
	}
	defer root.Close()
	if publish {
		if err = root.Mkdir(maintenanceLock, 0700); err != nil {
			if os.IsExist(err) {
				return state, inflight
			}
			return state, err
		}
		defer root.Remove(maintenanceLock)
	}
	if !p.previous.sameInstallation(root, p.origin) {
		return state, changed
	}
	work, err := p.targets(root)
	if err != nil {
		return state, err
	}
	state, err = p.previous.verify(ctx, p.origin, func(s progress) {
		s.Phase = "upgradeCheck"
		s.Upgrade = &p.info
		update(s)
	})
	state.Upgrade = &p.info
	if errors.Is(err, invalidFiles) {
		return state, modifiedBuild
	}
	if err != nil {
		return state, err
	}
	if !p.previous.sameInstallation(root, p.origin) {
		return state, changed
	}
	if p.uninstalling && publish {
		return p.detach(ctx, root, work, state, update)
	}
	free, err := capacity(q.Path)
	if err != nil {
		return state, err
	}
	if free < q.Required {
		return state, noSpace
	}
	if !publish {
		state.Phase = "upgradeReady"
		return state, nil
	}
	return a.applyUpdate(ctx, p, root, work, state, update)
}

/** A retired file moves into recovery. A newly introduced file may never replace user content. */
func (p *transition) targets(root *os.Root) ([]replacement, error) {
	var work []replacement
	appendPath := func(name string, retire, fresh bool) error {
		local, err := filepath.Localize(name)
		if err != nil {
			return damaged
		}
		info, err := repairTarget(root, local)
		if err != nil {
			return err
		}
		if fresh && info != nil {
			return componentConflict
		}
		if !fresh && info == nil {
			return modifiedBuild
		}
		work = append(work, replacement{name: local, before: info, retire: retire})
		return nil
	}
	for _, e := range p.changed {
		if err := appendPath(e.Path, false, false); err != nil {
			return nil, err
		}
	}
	for _, e := range p.retired {
		if err := appendPath(e.Path, true, false); err != nil {
			return nil, err
		}
	}
	for _, s := range p.newPaths {
		if err := appendPath(s, false, true); err != nil {
			return nil, err
		}
	}
	err := appendPath(receiptName, false, false)
	return work, err
}

/** Stage on the destination volume. After the commit begins, return only a verified result or roll back. */
func (a *archive) applyUpdate(ctx context.Context, p *transition, root *os.Root, work []replacement,
	state progress, update func(progress)) (progress, error) {
	stage := ".tenon-ready-" + rand.Text()
	if err := root.Mkdir(stage, 0700); err != nil {
		return state, err
	}
	defer root.RemoveAll(stage)
	state.Phase, state.Current, state.Total = "updating", 0, p.info.Bytes
	if err := a.prepareFiles(ctx, root, stage, p.extract, &state, update); err != nil {
		return state, err
	}
	if err := root.WriteFile(filepath.Join(stage, receiptName), p.receipt, 0600); err != nil {
		return state, err
	}
	if !p.previous.sameInstallation(root, p.origin) {
		return state, changed
	}
	state.Phase = "commit"
	update(state)
	if ctx.Err() != nil {
		return state, stopped
	}
	backup := "Tenon-Recovery-" + rand.Text()[:12]
	if err := root.Mkdir(backup, 0700); err != nil {
		return state, err
	}
	state.Backup = filepath.Join(p.target.Path, backup)
	err := publishRepairs(root, stage, backup, work, func() error {
		if !a.sameInstallation(root, p.target) || !p.protected(root, backup) {
			return changed
		}
		result, err := a.verify(context.WithoutCancel(ctx), p.target, func(progress) {})
		if err != nil {
			return changed
		}
		result.Phase = "upgraded"
		result.Backup = state.Backup
		result.Upgrade = &p.info
		state = result
		return nil
	})
	if err != nil && !errors.Is(err, restoreFailed) {
		root.RemoveAll(backup)
		state.Backup = ""
	}
	return state, err
}

/** Recheck every original after the move to catch edits racing the staging step. */
func (p *transition) protected(root *os.Root, folder string) bool {
	recovery, err := root.OpenRoot(folder)
	if err != nil {
		return false
	}
	defer recovery.Close()
	buf := make([]byte, 256<<10)
	for _, group := range [][]entry{p.changed, p.retired} {
		for _, e := range group {
			if !matches(context.Background(), recovery, e, buf) {
				return false
			}
		}
	}
	raw, err := recovery.ReadFile(receiptName)
	return err == nil && checksum(raw) == p.info.token
}
