package main

import (
	"context"
	"crypto/rand"
	"errors"
	"os"
	"path/filepath"
	"slices"
)

/** Re-read the receipt and the live files before acting on a previous check.
 * @param approved Exact failed entries the user reviewed, or nil for explicit CLI repair.
 */
func (a *archive) repair(ctx context.Context, q quote, approved []entry, update func(progress)) (progress, error) {
	state, err := a.verify(ctx, q, func(p progress) {
		p.Phase = "rescan"
		update(p)
	})
	if !errors.Is(err, invalidFiles) {
		return state, err
	}
	if approved != nil && !slices.Equal(approved, state.broken) {
		return state, changed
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
	stage := ".tenon-ready-" + rand.Text()
	backup := "Tenon-Recovery-" + rand.Text()[:12]
	work := make([]replacement, 0, len(state.broken))
	preserve := false
	state.Phase, state.Current, state.Total = "repair", 0, 0
	for _, e := range state.broken {
		path, err := filepath.Localize(e.Path)
		if err != nil {
			return state, damaged
		}
		info, err := repairTarget(root, path)
		if err != nil {
			return state, err
		}
		preserve = preserve || info != nil
		work = append(work, replacement{name: path, before: info})
		state.Total += e.Bytes
	}
	free, err := capacity(q.Path)
	if err != nil {
		return state, err
	}
	if free < state.Total+diskReserve {
		return state, noSpace
	}
	if err = root.Mkdir(stage, 0700); err != nil {
		return state, err
	}
	defer root.RemoveAll(stage)
	if err = a.prepareFiles(ctx, root, stage, state.broken, &state, update); err != nil {
		return state, err
	}
	if !a.sameInstallation(root, q) {
		return state, changed
	}
	state.Phase = "restoring"
	update(state)
	if ctx.Err() != nil {
		return state, stopped
	}
	if preserve {
		if err = root.Mkdir(backup, 0700); err != nil {
			return state, err
		}
		state.Backup = filepath.Join(q.Path, backup)
	}
	err = publishRepairs(root, stage, backup, work, func() error {
		final, err := a.verify(context.WithoutCancel(ctx), q, func(progress) {})
		if err == nil {
			final.Phase = "repaired"
			final.Repaired = len(work)
			final.Backup = state.Backup
			state = final
		}
		return err
	})
	if err != nil && err != restoreFailed && preserve {
		root.RemoveAll(backup)
		state.Backup = ""
	}
	return state, err
}

/** Extract and hash each replacement before moving any previously installed file. */
func (a *archive) prepareFiles(ctx context.Context, root *os.Root, stage string, files []entry, state *progress,
	update func(progress)) error {
	ready, err := root.OpenRoot(stage)
	if err != nil {
		return err
	}
	defer ready.Close()
	buf := make([]byte, 256<<10)
	for _, e := range files {
		state.Group = e.Group
		err = a.extract(ctx, ready, e, buf, func(n int64) {
			state.Current += n
			update(*state)
		})
		if err != nil {
			return err
		}
	}
	return nil
}
