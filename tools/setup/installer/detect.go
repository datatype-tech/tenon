package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

type machine struct {
	Platform    string              `json:"platform"`
	Version     string              `json:"version"`
	Compiler    string              `json:"compiler"`
	Path        string              `json:"path"`
	Sizes       map[string]int64    `json:"sizes"`
	Titles      map[string]int64    `json:"titles,omitempty"`
	Reserve     int64               `json:"reserve"`
	Available   bool                `json:"available"`
	Existing    string              `json:"existing"`
	Binder      string              `json:"binder"`
	Bindings    bool                `json:"bindings"`
	Typechecked bool                `json:"typechecked"`
	Compatible  bool                `json:"compatible"`
	Location    string              `json:"location"`
	Locale      string              `json:"locale"`
	Glibc       string              `json:"glibc"`
	Minimum     map[string]string   `json:"minimum,omitempty"`
	Missing     map[string][]string `json:"missing,omitempty"`
	BidDisabled bool                `json:"bidDisabled"`
}

var versionPattern = regexp.MustCompile(`^bid ([0-9]+[.][0-9]+[.][0-9]+)(?:[[:space:]]|$)`)

func probe(parent context.Context, duration time.Duration, program string, args ...string) string {
	ctx, cancel := context.WithTimeout(parent, duration)
	defer cancel()
	cmd := exec.CommandContext(ctx, program, args...)
	quiet(cmd)
	cmd.WaitDelay = time.Second
	text, err := cmd.Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(text))
}

/** Read the installed compiler's version. The installer never changes the system PATH. */
func detect(a *archive) machine {
	return inspectMachine(context.Background(), a, machineInfo(a))
}

func machineInfo(a *archive) machine {
	return machine{Platform: runtime.GOOS, Version: a.Version, Compiler: a.Compiler, Sizes: a.sizes, Titles: a.titleSizes(),
		Path: defaultPath(), Locale: locale(), Reserve: diskReserve}
}

/** Read both CLI and interactive diagnostics from the same set of probes. */
func inspectMachine(ctx context.Context, a *archive, m machine) machine {
	var version, libc, listing string
	if runtime.GOOS == "windows" {
		data := probe(ctx, 16*time.Second, "wsl.exe", "--exec", "/bin/sh", "-c", inspectWSL)
		version, libc, listing = parseWSL(data, &m)
	} else {
		m.Available = true
		if len(a.Runtime) > 0 {
			libc = probe(ctx, 6*time.Second, "getconf", "GNU_LIBC_VERSION")
			listing = probe(ctx, 6*time.Second, "/sbin/ldconfig", "-p")
		}
		filename := os.Getenv("BID")
		if filename == "" {
			filename = "bid"
		}
		path, err := exec.LookPath(filename)
		if err == nil && filepath.IsAbs(path) {
			version = probe(ctx, 6*time.Second, path, "--version")
			m.Location = path
			m.Binder = bindingTool(path)
			m.Bindings, m.Typechecked = inspectTools(ctx, path, m.Binder)
		}
	}
	if fields := versionPattern.FindStringSubmatch(version); len(fields) == 2 {
		m.Existing = fields[1]
		m.Compatible = m.Existing == m.Compiler && m.Bindings && m.Typechecked
	}
	m.checkRuntime(a.Runtime, libc, listing)
	return m
}

type options struct {
	Path     string `json:"path"`
	Engine   bool   `json:"engine"`
	Bid      string `json:"bid"`
	Games    bool   `json:"games"`
	Titles   string `json:"titles,omitempty"`
	Shortcut bool   `json:"shortcut"`
	Language string `json:"language"`
}

func (m machine) defaults() options {
	return options{Path: m.Path, Engine: m.Available, Bid: "auto", Games: true, Language: m.Locale}
}

func (o options) selectGroups(m machine) map[string]bool {
	sdk := o.Bid == "install" || o.Bid == "auto" && o.Engine && !m.Compatible && !m.BidDisabled
	return map[string]bool{"editor": true, "engine": o.Engine, "bid": sdk, "games": o.Games}
}
