package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const projectEnv = "TENON_NGX_PROJECT_ID"

type machine struct {
	Compiler string `json:"compiler"`
	Filename string `json:"filename"`
	Platform string `json:"platform"`
	Version  string `json:"version"`
	Language string `json:"language"`
	SDK      string `json:"sdk"`
	Folder   string `json:"folder"`
}

/** The project identifier belongs to the generated module, never to child process environments. */
func environment() []string {
	var env []string
	for _, entry := range os.Environ() {
		key, _, _ := strings.Cut(entry, "=")
		switch strings.ToUpper(key) {
		case projectEnv, "CL", "_CL_", "LINK", "_LINK_":
			continue
		}
		env = append(env, entry)
	}
	return env
}

/** Preselect an explicitly configured SDK only when it contains the expected files. */
func initial(t toolchain, lang string) machine {
	if lang == "" {
		lang = locale()
	}
	m := machine{Compiler: t.label, Filename: filename, Platform: runtime.GOOS, Version: version, Language: lang}
	if home, err := os.UserHomeDir(); err == nil {
		m.Folder = filepath.Join(home, "Tenon NGX")
	}
	keys := []string{"TENON_DLSS_SDK", "DLSS_SDK"}
	if runtime.GOOS == "windows" {
		keys = append(keys, "DLSS_WIN_SDK")
	}
	for _, key := range keys {
		path := os.Getenv(key)
		if absolute(path) && missing(path) == "" {
			m.SDK = filepath.Clean(path)
			break
		}
	}
	return m
}

/** Keep interactive builds distinct from unattended jobs that use a project environment variable. */
func run() int {
	build := flag.Bool("build", false, "build using TENON_NGX_PROJECT_ID from the environment")
	check := flag.Bool("check", false, "validate paths and project configuration without writing")
	info := flag.Bool("inspect", false, "report platform, compiler and detected SDK as JSON")
	sdk := flag.String("sdk", "", "absolute DLSS SDK directory")
	folder := flag.String("output", "", "absolute destination directory")
	lang := flag.String("lang", "", "zh or en")
	headless := flag.Bool("no-browser", false, "print the private loopback URL")
	flag.Parse()
	count := 0
	for _, enabled := range []bool{*build, *check, *info} {
		if enabled {
			count++
		}
	}
	if count > 1 || flag.NArg() != 0 || (*lang != "" && *lang != "en" && *lang != "zh") || (*headless && count > 0) {
		flag.Usage()
		return 2
	}
	id := strings.TrimSpace(os.Getenv(projectEnv))
	os.Unsetenv(projectEnv)
	t := detect()
	m := initial(t, *lang)
	if *sdk != "" {
		m.SDK = *sdk
	}
	if *folder != "" {
		m.Folder = *folder
	}
	writer := json.NewEncoder(os.Stdout)
	if *info {
		if writer.Encode(m) != nil {
			return 1
		}
		return 0
	}
	if *build || *check {
		o := options{m.SDK, m.Folder, id}
		state := t.check(o)
		if *build && state.Code == "ready" {
			state = t.build(context.Background(), o)
		}
		if writer.Encode(state) != nil || (state.Code != "ready" && state.Code != "done") {
			return 1
		}
		return 0
	}
	if err := serve(m, t, *headless, 15*time.Minute); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	return 0
}

/** Start the local UI unless the caller specified a command. */
func main() { os.Exit(run()) }
