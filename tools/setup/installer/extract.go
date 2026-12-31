package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
)

type progress struct {
	Upgrade        *upgradeSummary `json:"upgrade,omitempty"`
	Phase          string          `json:"phase"`
	Group          string          `json:"group"`
	Current        int64           `json:"current"`
	Total          int64           `json:"total"`
	Error          string          `json:"error,omitempty"`
	Path           string          `json:"path,omitempty"`
	Checked        int             `json:"checked,omitempty"`
	Failed         int             `json:"failed,omitempty"`
	First          string          `json:"first,omitempty"`
	Repair         bool            `json:"repair,omitempty"`
	Reclaimed      int64           `json:"reclaimed,omitempty"`
	Removed        int             `json:"removed,omitempty"`
	RecoveryBytes  int64           `json:"recoveryBytes,omitempty"`
	Repaired       int             `json:"repaired,omitempty"`
	Backup         string          `json:"backup,omitempty"`
	Selected       map[string]bool `json:"selected,omitempty"`
	broken         []entry
	ShortcutFailed bool `json:"shortcutFailed,omitempty"`
}

/** Stream a single entry to a new file within an isolated staging tree and verify its bytes. */
func (a *archive) extract(ctx context.Context, root *os.Root, e entry, buf []byte, advance func(int64)) error {
	name, err := filepath.Localize(e.Path)
	if err != nil {
		return damaged
	}
	if err = root.MkdirAll(filepath.Dir(name), 0755); err != nil {
		return err
	}
	r, err := a.openEntry(e.Path)
	if err != nil {
		return damaged
	}
	defer r.Close()
	f, err := root.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, os.FileMode(e.Mode))
	if err != nil {
		return err
	}
	defer f.Close()
	h := sha256.New()
	var copied int64
	for {
		if ctx.Err() != nil {
			return stopped
		}
		n, err := r.Read(buf)
		copied += int64(n)
		if copied > e.Bytes || err != nil && err != io.EOF {
			return damaged
		}
		if n != 0 {
			if _, writeErr := f.Write(buf[:n]); writeErr != nil {
				return writeErr
			}
			h.Write(buf[:n])
			advance(int64(n))
		}
		if err == io.EOF {
			break
		}
	}
	if copied != e.Bytes || hex.EncodeToString(h.Sum(nil)) != e.SHA256 {
		return damaged
	}
	return f.Close()
}

func (a *archive) stage(ctx context.Context, path string, q quote, update func(progress)) error {
	root, err := os.OpenRoot(path)
	if err != nil {
		return err
	}
	defer root.Close()
	list := a.index.selected(q.Selected)
	state := progress{Phase: "extract", Total: q.Size}
	buf := make([]byte, 256<<10)
	for _, e := range list.Files {
		state.Group = e.Group
		err = a.extract(ctx, root, e, buf, func(n int64) {
			state.Current += n
			update(state)
		})
		if err != nil {
			return err
		}
	}
	data, err := json.Marshal(list)
	if err != nil {
		return damaged
	}
	return root.WriteFile(receiptName, data, 0600)
}

/** Only the final rename publishes the destination. Cancellation removes the private stage. */
func (a *archive) install(ctx context.Context, m machine, o options, update func(progress)) error {
	q := o.estimate(m)
	if q.Error != "" {
		return errors.New(q.Error)
	}
	parent := filepath.Dir(q.Path)
	if err := os.MkdirAll(parent, 0755); err != nil {
		return err
	}
	stage, err := os.MkdirTemp(parent, ".tenon-stage-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	if err = a.stage(ctx, stage, q, update); err != nil {
		return err
	}
	update(progress{Phase: "commit", Total: q.Size, Current: q.Size})
	if ctx.Err() != nil {
		return stopped
	}
	if err = commit(stage, q.Path); err != nil {
		return err
	}
	warning := o.Shortcut && shortcut(q.Path) != nil
	update(progress{Phase: "done", Path: q.Path, Total: q.Size, Current: q.Size, ShortcutFailed: warning})
	return nil
}
