package main

import (
	"context"
	"errors"
	"os/exec"
	"strings"
	"time"
)

/** Use an installed desktop picker. Feed Tk a fixed script and keep the selected path
 * on stdout. No user-controlled string is interpreted as a command.
 */
func nativeAdapter(language string) (string, string) {
	title := "Select a trusted Tenon DLSS adapter"
	if language == "zh" {
		title = "选择可信的 Tenon DLSS 适配器"
	}
	return pickLibrary(title, "Tenon", "*.so")
}

/** The OS picker names a feature library. The caller checks every sibling NGX may use. */
func nativeRuntime(language string) (string, string) {
	title := "Select a library in a trusted NVIDIA DLSS folder"
	if language == "zh" {
		title = "在可信的 NVIDIA DLSS 目录中选择运行库"
	}
	return pickLibrary(title, "NVIDIA", "libnvidia-ngx-dlss*.so*")
}

func pickLibrary(title, kind, pattern string) (string, string) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	for _, program := range []string{"/usr/bin/zenity", "/usr/bin/kdialog", "/usr/bin/wish"} {
		if _, err := exec.LookPath(program); err != nil {
			continue
		}
		var cmd *exec.Cmd
		switch program {
		case "/usr/bin/zenity":
			cmd = exec.CommandContext(ctx, program, "--file-selection", "--title", title, "--file-filter="+kind+" | "+pattern)
		case "/usr/bin/kdialog":
			cmd = exec.CommandContext(ctx, program, "--title", title, "--getopenfilename", ".", pattern+"|"+kind)
		default:
			cmd = exec.CommandContext(ctx, program)
			cmd.Stdin = strings.NewReader("wm withdraw .\n" +
				"fconfigure stdout -encoding utf-8\n" +
				"set p [tk_getOpenFile -title {" + title + "} -filetypes {{{" + kind + "} {" + pattern + "}}}]\n" +
				"puts $p\nexit\n")
		}
		cmd.WaitDelay = time.Second
		out, err := cmd.Output()
		var failed *exec.ExitError
		if ctx.Err() != nil {
			return "", "cancelled"
		}
		if errors.As(err, &failed) && failed.ExitCode() == 1 {
			return "", "cancelled"
		}
		if err != nil {
			continue
		}
		name := strings.TrimSuffix(string(out), "\n")
		if name == "" {
			return "", "cancelled"
		}
		return name, ""
	}
	return "", "unavailable"
}
