package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
)

/** Derive every file from this package. Unknown files in the installation stay in place.
 * @param q Installation already identified by its exact receipt.
 * @param update Reports cancellable verification before the first file moves.
 */
func (a *archive) uninstall(ctx context.Context, q quote, update func(progress)) (progress, error) {
	p := &transition{previous: *a, origin: q, target: q, removal: true, uninstalling: true}
	before := a.index.selected(q.Selected)
	raw, err := json.Marshal(before)
	if err != nil || len(before.Files) == 0 || !q.Selected["editor"] {
		return progress{Path: q.Path}, badChoice
	}
	p.retired = before.Files
	p.info.token = checksum(raw)
	result, err := a.upgrade(ctx, p, machine{}, true, func(s progress) {
		s.Upgrade = nil
		if s.Phase == "upgradeCheck" || s.Phase == "verify" {
			s.Phase = "rescan"
		}
		update(s)
	})
	result.Upgrade = nil
	return result, err
}

/** Move receipt last and verify the originals before discarding any bytes. All renames
 * roll back on a conflict. The destination root itself is always preserved.
 */
func (p *transition) detach(ctx context.Context, root *os.Root, work []replacement, state progress,
	update func(progress)) (progress, error) {
	state.Phase = "uninstalling"
	update(state)
	if ctx.Err() != nil {
		return state, stopped
	}
	if len(work) != len(p.retired)+1 || work[len(work)-1].name != receiptName {
		return state, damaged
	}
	work[len(work)-1].retire = true
	folder := "Tenon-Recovery-" + rand.Text()[:12]
	if err := root.Mkdir(folder, 0700); err != nil {
		return state, err
	}
	state.Backup = filepath.Join(state.Path, folder)
	err := publishRepairs(root, "", folder, work, func() error {
		if !p.protected(root, folder) {
			return changed
		}
		for _, item := range work {
			if info, err := repairTarget(root, item.name); err != nil || info != nil {
				return changed
			}
		}
		return nil
	})
	if err != nil {
		if !errors.Is(err, restoreFailed) {
			prune(root, work, folder)
			if root.Remove(folder) == nil {
				state.Backup = ""
			}
		}
		return state, err
	}
	state.Removed = len(p.retired)
	state.Phase = "uninstalled"
	state.Selected = nil
	state.ShortcutFailed = removeShortcut(state.Path) != nil
	state.Reclaimed = discard(root, folder, work, p.retired)
	prune(root, work, "")
	prune(root, work, folder)
	if root.Remove(folder) == nil {
		state.Backup = ""
	}
	return state, nil
}

/** Remove only the exact files that were checked and renamed. A new or changed file
 * stays in recovery, including any file created by another process during cleanup.
 */
func discard(root *os.Root, folder string, work []replacement, retired []entry) int64 {
	staged, err := root.OpenRoot(folder)
	if err != nil {
		return 0
	}
	defer staged.Close()
	var total int64
	for i, item := range work {
		info, err := repairTarget(staged, item.name)
		if err != nil || !sameTarget(info, item.before) || info == nil {
			continue
		}
		if staged.Remove(item.name) == nil && i < len(retired) {
			total += retired[i].Bytes
		}
	}
	return total
}

/** Only remove empty parents of known files, deepest first. Earlier recovery folders
 * and user-owned projects are never traversed.
 */
func prune(root *os.Root, work []replacement, prefix string) {
	var dirs []string
	seen := make(map[string]bool)
	for _, item := range work {
		for d := filepath.Dir(item.name); d != "." && !seen[d]; d = filepath.Dir(d) {
			seen[d] = true
			dirs = append(dirs, filepath.Join(prefix, d))
		}
	}
	slices.Sort(dirs)
	for _, d := range slices.Backward(dirs) {
		if info, err := root.Lstat(d); err == nil && info.IsDir() && info.Mode()&os.ModeSymlink == 0 {
			root.Remove(d)
		}
	}
}
