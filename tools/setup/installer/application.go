package main

import (
	"os"
	"path/filepath"
	"runtime"
)

/** Resolve only the current installation's known launchers, accounting for omitted games. */
func (c *controller) application(name string) (string, error) {
	if c.installed == "" {
		return "", inflight
	}
	path := editorFile
	if name == "library" && c.chosen.Games && !c.library {
		path = "Tenon-Games"
		if runtime.GOOS == "windows" {
			path += ".exe"
		}
	} else if name != "editor" {
		game := gameFolder(name)
		if game == "" || !c.chosen.hasGame(name) {
			return "", badChoice
		}
		program := "game"
		if runtime.GOOS == "windows" {
			program += ".exe"
		}
		path = filepath.Join("Games", game, program)
	}
	full := filepath.Join(c.installed, path)
	if info, err := os.Lstat(full); err != nil || !info.Mode().IsRegular() {
		return "", badPath
	}
	return full, nil
}

/** Keep the launcher's default when older setup clients omit the language. */
func launchLocalized(file, language string) error {
	switch language {
	case "":
		return launch(file)
	case "en", "zh":
		return launch(file, "--lang", language)
	default:
		return badChoice
	}
}
