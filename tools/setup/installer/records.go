package main

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
)

/** A read-only view of the engine's version-one personal best slots.
 * Ignore missing, unsupported and incomplete files without changing a save.
 */
func personalBest(id string) int32 {
	dir, err := profilePath(id)
	if err != nil {
		return 0
	}
	name := id
	if id == "lantern" {
		name = "night-quay"
	}
	path := filepath.Join(dir, name+".json")
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > 1<<20 {
		return 0
	}
	file, err := os.Open(path)
	if err != nil {
		return 0
	}
	defer file.Close()
	body, err := io.ReadAll(io.LimitReader(file, info.Size()+1))
	if err != nil || int64(len(body)) != info.Size() {
		return 0
	}
	var slot struct {
		Version int32 `json:"version"`
		Data    struct {
			Best int32 `json:"best"`
		} `json:"data"`
	}
	if json.Unmarshal(body, &slot) != nil || slot.Version != 1 || slot.Data.Best < 1 {
		return 0
	}
	return slot.Data.Best
}

/** Only the scored games have a public result to show. */
func playerRecords() map[string]int32 {
	records := make(map[string]int32)
	for _, id := range []string{"meridian", "counterform", "relay", "flux", "voyage", "crossing", "lantern"} {
		if best := personalBest(id); best > 0 {
			records[id] = best
		}
	}
	return records
}
