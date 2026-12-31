package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
)

/** Keep local game data independent of the installation and its recovery copies. */
func dataHome() (string, error) {
	if runtime.GOOS == "windows" {
		return os.UserConfigDir()
	}
	if root := os.Getenv("XDG_DATA_HOME"); filepath.IsAbs(root) {
		return root, nil
	}
	home, err := os.UserHomeDir()
	if err != nil || !filepath.IsAbs(home) {
		return "", badPath
	}
	return filepath.Join(home, ".local", "share"), nil
}

/** Accept the stable catalog key only. The localized display name can change. */
func profilePath(id string) (string, error) {
	if gameFolder(id) == "" {
		return "", badChoice
	}
	if dir := os.Getenv("TENON_GAME_HOME"); dir != "" {
		if !filepath.IsAbs(dir) {
			return "", badPath
		}
		return filepath.Join(dir, id), nil
	}
	root, err := dataHome()
	if err != nil || !filepath.IsAbs(root) {
		return "", badPath
	}
	return filepath.Join(root, "Tenon", "Games", id), nil
}

func prepareProfile(id string) (string, error) {
	dir, err := profilePath(id)
	if err != nil {
		return "", err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	return dir, nil
}

/** Use a relative argument in a Unicode working directory for Win32 and Linux.
 * Both the completion screen and the library must load the same personal bests.
 */
func gameCommand(file, id, language string) (*exec.Cmd, error) {
	var args []string
	if language != "" {
		if language != "zh" && language != "en" {
			return nil, badChoice
		}
		args = append(args, "--lang", language)
	}
	dir, err := prepareProfile(id)
	if err != nil {
		return nil, badProfile
	}
	cmd := exec.Command(file, append(args, "--save-dir", ".")...)
	cmd.Dir = dir
	gameWindow(cmd)
	return cmd, nil
}
