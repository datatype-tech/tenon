package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"strings"
	"time"
)

/** Use the desktop language unless the user explicitly chose another. */
func locale() string {
	for _, key := range []string{"LC_ALL", "LC_MESSAGES", "LANGUAGE", "LANG"} {
		if value := os.Getenv(key); value != "" {
			if strings.HasPrefix(strings.ToLower(value), "zh") {
				return "zh"
			}
			break
		}
	}
	return "en"
}

/** Prefer an application window and fall back to the default browser. */
func browse(url string) bool {
	for _, app := range []string{"google-chrome", "chromium", "chromium-browser", "microsoft-edge"} {
		if launch(app, "--app="+url, "--window-size=1080,742") {
			return true
		}
	}
	return launch("xdg-open", url)
}

/** Let the user choose an existing directory. Text fields also accept future output folders. */
func directory(parent context.Context, lang string) result {
	title := "Choose folder"
	if lang == "zh" {
		title = "选择目录"
	}
	ctx, stop := context.WithTimeout(parent, 8*time.Minute)
	defer stop()
	for _, app := range []string{"/usr/bin/zenity", "/usr/bin/kdialog", "/usr/bin/wish"} {
		if !regular(app) {
			continue
		}
		var cmd *exec.Cmd
		switch app {
		case "/usr/bin/zenity":
			cmd = exec.CommandContext(ctx, app, "--file-selection", "--directory", "--title", title)
		case "/usr/bin/kdialog":
			cmd = exec.CommandContext(ctx, app, "--title", title, "--getexistingdirectory")
		default:
			cmd = exec.CommandContext(ctx, app)
			cmd.Stdin = strings.NewReader("wm withdraw .\nfconfigure stdout -encoding utf-8\n" +
				"puts [tk_chooseDirectory -mustexist 1 -title {" + title + "}]\nexit\n")
		}
		cmd.WaitDelay = time.Second
		out, err := cmd.Output()
		var exited *exec.ExitError
		if ctx.Err() != nil || (errors.As(err, &exited) && exited.ExitCode() == 1) {
			return result{Code: "cancelled"}
		}
		if err != nil {
			continue
		}
		path := strings.TrimSuffix(string(out), "\n")
		if path == "" {
			return result{Code: "cancelled"}
		}
		if absolute(path) {
			return result{Code: "picked", Detail: path}
		}
	}
	return result{Code: "picker"}
}
