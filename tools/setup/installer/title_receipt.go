package main

import (
	"bytes"
	"encoding/json"
)

/** Remember only the manifest positions and metadata of omitted games. No game data is stored here. */
type omittedEntry struct {
	Position int   `json:"position"`
	File     entry `json:"file"`
}

/** Keep installed files separate from metadata needed to authenticate a future upgrade. */
func (i index) selected(groups map[string]bool) index {
	result := i
	result.Files, result.Omitted = nil, nil
	for _, e := range i.Files {
		if !groups[e.Group] {
			continue
		}
		if includes(groups, e) {
			result.Files = append(result.Files, e)
		} else {
			pos := len(result.Files) + len(result.Omitted)
			result.Omitted = append(result.Omitted, omittedEntry{pos, e})
		}
	}
	return result
}

/** Restore the exact full-library manifest for lookup in the existing trusted upgrade catalog. */
func (i index) fullReceipt() (index, bool) {
	total := len(i.Files) + len(i.Omitted)
	if total > 50000 {
		return index{}, false
	}
	full := i
	full.Omitted = nil
	full.Files = make([]entry, total)
	used, skipped := 0, 0
	for n := range full.Files {
		if skipped < len(i.Omitted) && i.Omitted[skipped].Position == n {
			row := i.Omitted[skipped]
			if titleKey(row.File) == "" {
				return index{}, false
			}
			full.Files[n] = row.File
			skipped++
		} else {
			if used >= len(i.Files) {
				return index{}, false
			}
			full.Files[n] = i.Files[used]
			used++
		}
	}
	return full, skipped == len(i.Omitted) && used == len(i.Files)
}

/** Verify both directions. A subset may omit entire known titles, never a shared file or part of a title. */
func (a *archive) previousBuild(before index, raw []byte, groups map[string]bool) string {
	if len(before.Omitted) == 0 {
		return a.previous[checksum(raw)]
	}
	full, ok := before.fullReceipt()
	if !ok {
		return ""
	}
	basis, err := json.Marshal(full)
	if err != nil {
		return ""
	}
	id := a.previous[checksum(basis)]
	if id == "" {
		return ""
	}
	projected, err := json.Marshal(full.selected(groups))
	if err != nil || !bytes.Equal(raw, projected) {
		return ""
	}
	return id
}
