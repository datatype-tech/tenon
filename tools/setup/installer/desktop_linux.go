package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

const editorFile = "Editor/TenonEditor-linux-x64"

func defaultPath() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Applications", "Tenon")
}

func quiet(*exec.Cmd)      {}
func gameWindow(*exec.Cmd) {}

func locale() string {
	for _, name := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		if value := os.Getenv(name); value != "" {
			if strings.HasPrefix(value, "zh") {
				return "zh"
			}
			break
		}
	}
	return "en"
}

func places() []string {
	home, _ := os.UserHomeDir()
	return []string{home, "/", "/mnt", "/media"}
}

func capacity(path string) (int64, error) {
	var stat syscall.Statfs_t
	err := syscall.Statfs(path, &stat)
	return int64(stat.Bavail) * stat.Bsize, err
}

func openFolder(folder string) error { return launch("xdg-open", folder) }

func browse(url string) error {
	if os.Geteuid() != 0 {
		for _, app := range []string{"google-chrome", "chromium", "microsoft-edge", "chromium-browser"} {
			if launch(app, "--app="+url, "--window-size=1180,800") == nil {
				return nil
			}
		}
	}
	return launch("xdg-open", url)
}

func menuPath() (string, error) {
	root, err := dataHome()
	if err != nil {
		return "", err
	}
	return filepath.Join(root, "applications", "tenon-editor.desktop"), nil
}

func menuEntry(dest string) string {
	escape := strings.NewReplacer("\\", "\\\\\\\\", "\"", "\\\\\"", "`", "\\\\`", "$", "\\\\$", "%", "%%")
	app := escape.Replace(filepath.Join(dest, editorFile))
	icon := strings.ReplaceAll(filepath.Join(dest, "Editor", "Tenon.svg"), "\\", "\\\\")
	return "[Desktop Entry]\nType=Application\nName=Tenon Editor\nExec=\"" + app + "\"\nIcon=" + icon +
		"\nTerminal=false\nCategories=Development;Graphics;\n"
}

/** Only discard an unchanged launcher for this installation. */
func removeShortcut(dest string) error {
	path, err := menuPath()
	if err != nil {
		return err
	}
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	expected := menuEntry(dest)
	if !info.Mode().IsRegular() || info.Size() != int64(len(expected)) {
		return nil
	}
	data, err := os.ReadFile(path)
	if err != nil || string(data) != expected {
		return err
	}
	now, err := os.Lstat(path)
	if err != nil || !sameTarget(info, now) {
		return err
	}
	return os.Remove(path)
}

/** Install one current-user menu entry. Leave any existing entry intact. */
func shortcut(dest string) error {
	path, err := menuPath()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return err
	}
	content := menuEntry(dest)
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if err != nil {
		return err
	}
	if _, err = f.WriteString(content); err != nil {
		f.Close()
		os.Remove(path)
		return err
	}
	return f.Close()
}
