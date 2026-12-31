package main

import (
	"maps"
	"strings"
)

const titlePrefix = "game:"

/** A title owns its whole folder, including licenses and streamed data. Tools stay with the library. */
func titleKey(e entry) string {
	if e.Group != "games" {
		return ""
	}
	tail, ok := strings.CutPrefix(e.Path, "Games/")
	if !ok {
		return ""
	}
	folder, _, ok := strings.Cut(tail, "/")
	if ok {
		for _, game := range games {
			if folder == game.Name {
				return titlePrefix + game.Project
			}
		}
	}
	return ""
}

/** Partial selection requires an executable for every title. Older four-group bundles remain valid. */
func (i index) titleSizes() map[string]int64 {
	sizes, playable := map[string]int64{}, map[string]bool{}
	for _, e := range i.Files {
		key := titleKey(e)
		if key == "" {
			continue
		}
		id := strings.TrimPrefix(key, titlePrefix)
		sizes[id] += e.Bytes
		if e.Path == "Games/"+gameFolder(id)+"/game" || e.Path == "Games/"+gameFolder(id)+"/game.exe" {
			playable[id] = true
		}
	}
	if len(playable) != len(games) {
		return nil
	}
	return sizes
}

func partialGames(selected map[string]bool) bool {
	for key, on := range selected {
		if on && strings.HasPrefix(key, titlePrefix) {
			return true
		}
	}
	return false
}

func includes(selected map[string]bool, e entry) bool {
	if !selected[e.Group] {
		return false
	}
	key := titleKey(e)
	return key == "" || selected[key] || !partialGames(selected)
}

/** The whole-library representation keeps existing receipts and package upgrade digests identical. */
func clearTitles(selected map[string]bool) {
	for k := range selected {
		if strings.HasPrefix(k, titlePrefix) {
			delete(selected, k)
		}
	}
}

/** Collapse a complete or empty selection into one component flag. */
func setTitles(selected, keys map[string]bool) {
	clearTitles(selected)
	if len(keys) == 0 {
		delete(selected, "games")
		return
	}
	selected["games"] = true
	if len(keys) < len(games) {
		maps.Copy(selected, keys)
	}
}

func (o options) pickTitles(q *quote, m machine) error {
	if o.Titles == "" {
		return nil
	}
	if !o.Games || len(m.Titles) != len(games) {
		return badChoice
	}
	keys := map[string]bool{}
	for _, id := range strings.Split(o.Titles, ",") {
		key := titlePrefix + id
		if m.Titles[id] <= 0 || keys[key] {
			return badChoice
		}
		keys[key] = true
	}
	setTitles(q.Selected, keys)
	for id, size := range m.Titles {
		if !keys[titlePrefix+id] {
			q.Size -= size
		}
	}
	return nil
}

/** A request changes either the whole games component or named titles, never both. */
func changeTitles(before map[string]bool, requested []string, add bool) (map[string]bool, []string, error) {
	selected := maps.Clone(before)
	keys, other := make(map[string]bool), []string{}
	full := before["games"] && !partialGames(before)
	for _, g := range games {
		key := titlePrefix + g.Project
		if full || before[key] {
			keys[key] = true
		}
	}
	all, changed := false, false
	for _, key := range requested {
		id, title := strings.CutPrefix(key, titlePrefix)
		if !title {
			other = append(other, key)
			all = all || key == "games"
			continue
		}
		if gameFolder(id) == "" || keys[key] == add {
			return nil, nil, badChoice
		}
		changed = true
		if add {
			keys[key] = true
		} else {
			delete(keys, key)
		}
	}
	if changed && all {
		return nil, nil, badChoice
	}
	if changed {
		setTitles(selected, keys)
	}
	return selected, other, nil
}

/** Expose only the installed games, keeping the order and names from the embedded game catalog. */
func titleCatalog(selected map[string]bool) []gameEntry {
	if !partialGames(selected) {
		return games
	}
	var subset []gameEntry
	for _, game := range games {
		if selected[titlePrefix+game.Project] {
			subset = append(subset, game)
		}
	}
	return subset
}

func (o options) hasGame(id string) bool {
	return o.Games && (o.Titles == "" || strings.Contains(","+o.Titles+",", ","+id+","))
}
