package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

/** Use the regular archive reader and installer for every title, with small identical payloads. */
func catalogKit(t *testing.T) (*archive, machine, options) {
	t.Helper()
	a, m, o := testKit(t, nil)
	template := a.Files[3]
	for _, game := range games {
		for _, name := range []string{"game", "licenses/notice.txt"} {
			item := template
			item.Path = "Games/" + game.Name + "/" + name
			a.Files = append(a.Files, item)
			a.content[item.Path] = a.content[template.Path]
			a.sizes["games"] += item.Bytes
		}
	}
	m.Titles = a.titleSizes()
	o.Engine = false
	o.Titles = "lantern,meridian"
	return a, m, o
}

func TestOnlyChosenGames(t *testing.T) {
	a, m, o := catalogKit(t)
	ctx := t.Context()
	for _, list := range []string{"lantern,lantern", "Meridian", "missing", "flux,", ",", "game:flux"} {
		bad := o
		bad.Titles = list
		if q := bad.estimate(m); q.Error != "options" {
			t.Fatal(list, q)
		}
	}
	q := o.estimate(m)
	if q.Size != m.Sizes["editor"]+5*a.Files[3].Bytes || q.Required != q.Size+diskReserve {
		t.Fatal(q)
	}
	if err := a.install(ctx, m, o, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	verify := func(ids string) quote {
		t.Helper()
		found, err := a.installed(o.Path)
		if err != nil {
			t.Fatal(err)
		}
		state, err := a.verify(ctx, found, ignoreUpdate)
		if err != nil || state.Total != state.Current || state.Total != found.Size {
			t.Fatal(state, err)
		}
		for _, g := range games {
			owned := found.Selected["games"] && (!partialGames(found.Selected) || found.Selected[titlePrefix+g.Project])
			if strings.Contains(","+ids+",", ","+g.Project+",") != owned {
				t.Fatal(ids, found.Selected)
			}
		}
		return found
	}
	q = verify("meridian,lantern")
	unselected := filepath.Join(o.Path, "Games", "Flux Core", "game")
	if _, err := os.Stat(unselected); !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(unselected), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(unselected, []byte("personal"), 0600); err != nil {
		t.Fatal(err)
	}
	selected := filepath.Join(o.Path, "Games", "Night Quay", "game")
	if err := os.Remove(selected); err != nil {
		t.Fatal(err)
	}
	if state, err := a.repair(ctx, q, nil, ignoreUpdate); err != nil || state.Failed > 1 {
		t.Fatal(state, err)
	}
	if _, err := a.extend(ctx, q, []string{"game:flux"}, m, ignoreUpdate); !errors.Is(err, componentConflict) {
		t.Fatal(err)
	}
	if _, err := a.extend(ctx, q, []string{"game:crossing", "engine"}, m, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	q = verify("meridian,lantern,crossing")
	if _, err := a.removeGroups(ctx, q, []string{"game:meridian", "engine"}, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	q = verify("lantern,crossing")
	if _, err := a.removeGroups(ctx, q, []string{"game:crossing", "game:lantern"}, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	q = verify("")
	if _, err := a.extend(ctx, q, []string{"game:lantern"}, m, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	q = verify("lantern")
	if _, err := a.uninstall(ctx, q, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(unselected); err != nil || string(data) != "personal" {
		t.Fatal(string(data), err)
	}
}

/** A catalog with no per-game index allows only complete component changes. */
func TestTitleChangeRules(t *testing.T) {
	a, m, o := testKit(t, nil)
	base := o.selectGroups(m)
	if _, err := a.remainingGroups(base, []string{"game:meridian"}); !errors.Is(err, badChoice) {
		t.Fatal("legacy bundle accepted partial removal", err)
	}
	a, m, o = catalogKit(t)
	q := o.estimate(m)
	added, err := additionalGroups(q.Selected, []string{"games"}, m)
	if err != nil || partialGames(added) || !added["games"] || !partialGames(q.Selected) {
		t.Fatal(err, added)
	}
	for _, group := range [][]string{{"games", "game:flux"}, {"game:flux", "game:flux"}, {"game:lantern"}} {
		if _, err := additionalGroups(q.Selected, group, m); !errors.Is(err, badChoice) {
			t.Fatal(group, err)
		}
	}
	if _, err := additionalGroups(q.Selected, []string{"games", "games"}, m); !errors.Is(err, badChoice) {
		t.Fatal(err)
	}
}

/** Register one published full-library digest, then verify a partial install through an upgrade. */
func TestTitleUpgrade(t *testing.T) {
	a, m, o := catalogKit(t)
	ctx := t.Context()
	if err := a.install(ctx, m, o, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	full := a.index.selected(o.selectGroups(m))
	data, _ := json.Marshal(full)
	a.previous[checksum(data)] = "d123456789ab"
	a.Version = "next"
	p, err := a.upgradePlan(o.Path)
	if err != nil || p.info.Added != 0 || p.info.Kept != 6 {
		t.Fatal(p, err)
	}
	q, prior, raw, err := receiptAt(o.Path)
	if err != nil || len(prior.Omitted) == 0 || a.previousBuild(prior, raw, q.Selected) == "" {
		t.Fatal(err)
	}
	for _, mutate := range []func(*index){
		func(i *index) { i.Omitted[0].File.Bytes++ },
		func(i *index) { i.Omitted[0].Position++ },
		func(i *index) { i.Omitted = i.Omitted[1:] },
		func(i *index) { i.Files[0].Path = "forgotten" },
		func(i *index) { i.Omitted[0].File.Group = "bid" },
	} {
		var forged index
		if err := json.Unmarshal(raw, &forged); err != nil {
			t.Fatal(err)
		}
		mutate(&forged)
		bad, _ := json.Marshal(forged)
		if a.previousBuild(forged, bad, q.Selected) != "" {
			t.Fatal("accepted a noncanonical subset")
		}
	}
	if _, err := a.upgrade(ctx, p, m, true, ignoreUpdate); err != nil {
		t.Fatal(err)
	}
	now, err := a.installed(o.Path)
	if err != nil || !now.Selected["game:lantern"] || now.Selected["game:flux"] || now.Size != p.origin.Size {
		t.Fatal(now, err)
	}
}
