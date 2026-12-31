package main

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"runtime"
)

var modifiedBuild = errors.New("modifiedBuild")

/** The display identifier is abbreviated. Approval and rechecks use the entire receipt digest. */
type upgradeSummary struct {
	From     string `json:"from"`
	To       string `json:"to"`
	Version  string `json:"version"`
	Added    int    `json:"added"`
	Retired  int    `json:"retired"`
	Replaced int    `json:"replaced"`
	Kept     int    `json:"kept"`
	Bytes    int64  `json:"bytes"`
	Recovery int64  `json:"recovery"`
	token    string
}

type transition struct {
	uninstalling bool
	removal      bool
	previous     archive
	origin       quote
	target       quote
	info         upgradeSummary
	extract      []entry
	changed      []entry
	retired      []entry
	newPaths     []string
	receipt      []byte
}

/** Only accept receipts listed by the release builder. Never infer ownership from a name or version. */
func (a *archive) upgradePlan(path string) (*transition, error) {
	q, before, raw, err := receiptAt(path)
	if err != nil {
		return nil, err
	}
	token := checksum(raw)
	prior := a.previousBuild(before, raw, q.Selected)
	if prior == "" || before.Platform != runtime.GOOS || before.Schema != a.Schema {
		return nil, otherBuild
	}
	previous := before
	if len(before.Omitted) > 0 {
		previous, _ = before.fullReceipt()
		if len(a.titleSizes()) != len(games) {
			return nil, otherBuild
		}
	}
	p := &transition{previous: archive{index: previous}, origin: q, target: q}
	p.info = upgradeSummary{From: prior, To: a.release, Version: before.Version, token: token}
	left := make(map[string]entry)
	for _, e := range before.Files {
		if _, err := filepath.Localize(e.Path); err != nil || e.Path == "." || e.Path == receiptName {
			return nil, otherBuild
		}
		left[e.Path] = e
		p.origin.Size += e.Bytes
	}
	list := a.index.selected(q.Selected)
	for _, e := range list.Files {
		p.target.Size += e.Bytes
		old, exists := left[e.Path]
		delete(left, e.Path)
		if exists && old == e {
			p.info.Kept++
			continue
		}
		p.extract = append(p.extract, e)
		p.info.Bytes += e.Bytes
		if exists {
			p.changed = append(p.changed, old)
			p.info.Replaced++
			p.info.Recovery += old.Bytes
		} else {
			p.newPaths = append(p.newPaths, e.Path)
			p.info.Added++
		}
	}
	for _, e := range before.Files {
		if _, retire := left[e.Path]; retire {
			p.retired = append(p.retired, e)
			p.info.Retired++
			p.info.Recovery += e.Bytes
		}
	}
	p.receipt, err = json.Marshal(list)
	if err != nil || len(p.receipt) > 16<<20 {
		return nil, damaged
	}
	if checksum(p.receipt) == token {
		return nil, badChoice
	}
	return p, nil
}

/** Estimate new allocations without crediting any file that will move to recovery. */
func (p *transition) offer(m machine) quote {
	q := p.target
	q.Upgrade = &p.info
	q.Required = p.info.Bytes + int64(len(p.receipt)) + diskReserve
	q.Free, _ = capacity(q.Path)
	if !p.removal && (q.Selected["engine"] && !m.Available || q.Selected["bid"] && m.BidDisabled) {
		q.Error = problem(badChoice)
	}
	return q
}
