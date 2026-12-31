package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
)

var otherBuild = errors.New("otherBuild")
var invalidFiles = errors.New("fileMismatch")

/** Read a bounded regular receipt without trusting any embedded path. */
func receiptAt(path string) (quote, index, []byte, error) {
	q := quote{Path: filepath.Clean(path), Selected: make(map[string]bool)}
	if _, err := destination(path); !errors.Is(err, busyPath) {
		return q, index{}, nil, badPath
	}
	root, err := os.OpenRoot(q.Path)
	if err != nil {
		return q, index{}, nil, badPath
	}
	defer root.Close()
	stat, err := root.Lstat(receiptName)
	if err != nil || !stat.Mode().IsRegular() || stat.Size() > 16<<20 {
		return q, index{}, nil, busyPath
	}
	file, err := root.Open(receiptName)
	if err != nil {
		return q, index{}, nil, busyPath
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(file, 16<<20+1))
	var receipt index
	if err != nil || int64(len(raw)) != stat.Size() || json.Unmarshal(raw, &receipt) != nil {
		return q, index{}, nil, otherBuild
	}
	for _, item := range receipt.Files {
		q.Selected[item.Group] = true
	}
	if len(receipt.Omitted) > 0 {
		for _, e := range receipt.Files {
			if key := titleKey(e); key != "" {
				q.Selected[key] = true
			}
		}
		if !partialGames(q.Selected) {
			return q, index{}, nil, otherBuild
		}
	}
	if !q.Selected["editor"] || q.Selected["bid"] && !q.Selected["engine"] {
		return q, index{}, nil, otherBuild
	}
	return q, receipt, raw, nil
}

/** Use the receipt only to identify whole components. File names, sizes and hashes
 * always come from the current package. Additional files in the directory are ignored.
 */
func (a *archive) installed(path string) (quote, error) {
	q, _, raw, err := receiptAt(path)
	if err != nil {
		return q, err
	}
	expected := a.index.selected(q.Selected)
	for _, e := range expected.Files {
		q.Size += e.Bytes
	}
	data, err := json.Marshal(expected)
	if err != nil || !bytes.Equal(raw, data) {
		return q, otherBuild
	}
	q.Verify = true
	q.Free, _ = capacity(q.Path)
	return q, nil
}

/** Identify an earlier installation without allocating space or changing the user's selection. */
func (a *archive) preview(o options, m machine) quote {
	q := o.estimate(m)
	if q.Error == "occupied" {
		old, err := a.installed(o.Path)
		if err == nil {
			return old
		}
		if errors.Is(err, otherBuild) {
			plan, planErr := a.upgradePlan(o.Path)
			if planErr == nil {
				offer := plan.offer(m)
				if offer.Error == "" {
					offer.Error = problem(offer.checkSpace())
				}
				return offer
			}
		}
		q.Error = problem(err)
	}
	return q
}

/** Hash one regular file in bounded chunks, checking cancellation between reads. */
func matches(ctx context.Context, root *os.Root, item entry, buf []byte) bool {
	path, err := filepath.Localize(item.Path)
	if err != nil {
		return false
	}
	info, err := repairTarget(root, path)
	if err != nil || info == nil || !info.Mode().IsRegular() || info.Size() != item.Bytes {
		return false
	}
	if runtime.GOOS != "windows" && item.Mode&0100 != 0 && info.Mode()&0100 == 0 {
		return false
	}
	file, err := root.Open(path)
	if err != nil {
		return false
	}
	defer file.Close()
	h := sha256.New()
	var read int64
	for ctx.Err() == nil {
		n, err := file.Read(buf)
		read += int64(n)
		if read > item.Bytes {
			return false
		}
		h.Write(buf[:n])
		if err != nil {
			return err == io.EOF && read == item.Bytes && hex.EncodeToString(h.Sum(nil)) == item.SHA256
		}
	}
	return false
}

/** A verification request never stages, repairs or launches any installed program. */
func (a *archive) verify(ctx context.Context, q quote, update func(progress)) (progress, error) {
	state := progress{Phase: "verify", Path: q.Path, Total: q.Size}
	root, err := os.OpenRoot(q.Path)
	if err != nil {
		return state, badPath
	}
	defer root.Close()
	buf := make([]byte, 256<<10)
	for _, e := range a.Files {
		if !includes(q.Selected, e) {
			continue
		}
		ok := matches(ctx, root, e, buf)
		if ctx.Err() != nil {
			return state, stopped
		}
		if !ok {
			state.Failed++
			state.broken = append(state.broken, e)
			if state.First == "" {
				state.First = e.Path
			}
		}
		state.Group = e.Group
		state.Current += e.Bytes
		state.Checked++
		update(state)
	}
	if ctx.Err() != nil {
		return state, stopped
	}
	if state.Failed != 0 {
		return state, invalidFiles
	}
	state.Phase = "verified"
	state.Selected = q.Selected
	return state, nil
}
