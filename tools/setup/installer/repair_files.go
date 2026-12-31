package main

import (
	"errors"
	"os"
	"path/filepath"
)

var restoreFailed = errors.New("restoreFailed")
var changed = errors.New("changed")

/** A repair may replace regular bundle files only. A missing parent can be recreated,
 * but following an alias could move an unrelated project into the backup.
 */
func repairTarget(root *os.Root, name string) (os.FileInfo, error) {
	for part := filepath.Dir(name); part != "."; part = filepath.Dir(part) {
		info, err := root.Lstat(part)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			return nil, changed
		}
	}
	info, err := root.Lstat(name)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil || !info.Mode().IsRegular() {
		return nil, changed
	}
	return info, nil
}

func sameTarget(a, b os.FileInfo) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return os.SameFile(a, b) && a.Size() == b.Size() && a.ModTime().Equal(b.ModTime()) && a.Mode() == b.Mode()
}

type replacement struct {
	name    string
	before  os.FileInfo
	saved   string
	created os.FileInfo
	retire  bool
}

/** Keep originals on the destination volume. Reserve a missing name exclusively
 * before replacing it so a second repair cannot silently overwrite a new file.
 */
func (r *replacement) publish(root *os.Root, stage, backup string) error {
	actual, err := repairTarget(root, r.name)
	if err != nil || !sameTarget(actual, r.before) {
		return changed
	}
	if actual != nil {
		old := filepath.Join(backup, r.name)
		if err = root.MkdirAll(filepath.Dir(old), 0700); err != nil {
			return err
		}
		if err = root.Rename(r.name, old); err != nil {
			return err
		}
		r.saved = old
	} else if err = root.MkdirAll(filepath.Dir(r.name), 0755); err != nil {
		return err
	}
	if r.retire {
		return nil
	}
	source := filepath.Join(stage, r.name)
	info, err := root.Lstat(source)
	if err != nil || !info.Mode().IsRegular() {
		return damaged
	}
	file, err := root.OpenFile(r.name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	r.created, err = file.Stat()
	closeErr := file.Close()
	if err != nil || closeErr != nil {
		return errors.Join(err, closeErr)
	}
	if err = root.Rename(source, r.name); err != nil {
		return err
	}
	r.created = info
	return nil
}

/** Undo only files created here. Keep the recovery folder on any conflict. */
func (r *replacement) rollback(root *os.Root) bool {
	if r.created == nil && r.saved == "" {
		return true
	}
	now, err := repairTarget(root, r.name)
	if err != nil || now != nil && !sameTarget(now, r.created) {
		return false
	}
	if now != nil && root.Remove(r.name) != nil {
		return false
	}
	if r.saved != "" && root.Rename(r.saved, r.name) != nil {
		return false
	}
	return true
}

/** Roll back in reverse commit order, attempting every entry even after a conflict. */
func publishRepairs(root *os.Root, stage, backup string, work []replacement, check func() error) error {
	var err error
	for i := range work {
		if err = work[i].publish(root, stage, backup); err != nil {
			break
		}
	}
	if err == nil {
		err = check()
	}
	if err != nil {
		for i := len(work) - 1; i >= 0; i-- {
			if !work[i].rollback(root) {
				err = restoreFailed
			}
		}
	}
	return err
}
