package main

import (
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"unicode/utf16"
)

/** Values from the library are translated into a closed set of game options.
 * No field is a filename, executable, environment variable or raw argument list.
 */
type devicePlan struct {
	Mode    string `json:"mode"`
	Width   int    `json:"width,omitempty"`
	Height  int    `json:"height"`
	Rays    bool   `json:"rays"`
	Model   string `json:"model"`
	Frames  string `json:"frames"`
	Target  int    `json:"target"`
	Refresh int    `json:"refresh"`
	Reflex  string `json:"reflex,omitempty"`
}

type deviceKey struct {
	Game string
	Plan devicePlan
}

func (p devicePlan) arguments() ([]string, error) {
	switch p.Mode {
	case "quality", "balanced", "performance", "ultra-performance", "dlaa":
	default:
		return nil, badChoice
	}
	if !p.output().allowed(false) {
		return nil, badChoice
	}
	switch p.Frames {
	case "off", "auto", "2x", "3x", "4x", "5x", "6x":
	default:
		return nil, badChoice
	}
	switch p.Target {
	case 0, 30, 60, 90, 120, 144, 165, 240:
	default:
		return nil, badChoice
	}
	switch p.Refresh {
	case 0, 30, 40, 45, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 200, 240, 300, 360, 480, 500, 540, 600, 1000:
	default:
		return nil, badChoice
	}
	if (p.Mode == "dlaa" && p.Target != 0) || (p.Frames != "auto" && p.Refresh != 0) {
		return nil, badChoice
	}
	rr, option, choices := "off", "--dlss-model", "JKLM"
	if p.Rays {
		rr, option, choices = "on", "--rr-model", "DEF"
	}
	if p.Model != "default" && (len(p.Model) != 1 || !strings.Contains(choices, p.Model)) {
		return nil, badChoice
	}
	args := []string{"--width", strconv.Itoa(p.output().Width), "--height", strconv.Itoa(p.Height),
		"--dlss", p.Mode, "--dlss-rr", rr, option, p.Model, "--dlss-target", strconv.Itoa(p.Target),
		"--frame-generation", p.Frames}
	if p.Frames == "auto" {
		args = append(args, "--frame-target", strconv.Itoa(p.Refresh))
	}
	switch p.Reflex {
	case "":
	case "off", "auto", "on", "boost":
		args = append(args, "--reflex", p.Reflex)
	default:
		return nil, badChoice
	}
	return args, nil
}

/** Match the adapter filename rules used by the native client without loading it. */
func adapterState(file string) string {
	path := os.Getenv("TENON_NGX_MODULE_PATH")
	explicit := path != ""
	if !explicit {
		name := "libtenon_ngx.so"
		if runtime.GOOS == "windows" {
			name = "tenon_ngx.dll"
		}
		path = filepath.Join(filepath.Dir(file), name)
	}
	if !validModulePath(path) {
		return "invalid"
	}
	info, err := os.Stat(path)
	if err == nil && info.Mode().IsRegular() {
		return "present"
	}
	if !explicit && os.IsNotExist(err) {
		return ""
	}
	return "invalid"
}

/** Keep platform-specific path limits consistent with the native module loader. */
func validModulePath(path string) bool {
	if !filepath.IsAbs(path) {
		return false
	}
	if runtime.GOOS == "windows" {
		return len(filepath.VolumeName(path)) == 2 && path[1] == ':' && len(utf16.Encode([]rune(path))) < 32768
	}
	return len(path) < 4096
}
