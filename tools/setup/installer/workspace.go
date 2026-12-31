package main

import (
	"bufio"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

var sdkFailed = errors.New("sdkFailed")

type workspace struct {
	sync.Mutex
	url string
}

/** Only return loopback URLs in the exact format emitted by the Tenon project browser. */
func projectURL(line string) string {
	return announcedURL(line, "projects")
}

func announcedURL(line, program string) string {
	fields := strings.Fields(line)
	const prefix = "http://127.0.0.1:"
	if len(fields) != 3 || fields[0] != "Tenon" || fields[1] != program ||
		!strings.HasPrefix(fields[2], prefix) || !strings.HasSuffix(fields[2], "/") {
		return ""
	}
	port := fields[2][len(prefix) : len(fields[2])-1]
	n, err := strconv.ParseUint(port, 10, 16)
	if err != nil || n == 0 || strconv.FormatUint(n, 10) != port {
		return ""
	}
	return fields[2]
}

/** Windows hosts launch the SDK inside the same WSL distribution used by the compiler. */
func workspaceCommand(dest, language string) (*exec.Cmd, error) {
	executable := filepath.Join(dest, "tenon")
	if info, err := os.Lstat(executable); err != nil || !info.Mode().IsRegular() {
		return nil, badPath
	}
	args := []string{"editor", "--desktop", "--no-open", "--lang", language}
	if runtime.GOOS == "windows" {
		executable = "wsl.exe"
		args = append([]string{"--cd", dest, "--exec", "/bin/sh", "./tenon"}, args...)
	}
	cmd := exec.Command(executable, args...)
	cmd.Dir = dest
	quiet(cmd)
	return cmd, nil
}

/** Reuse one SDK instance. The editor manages its lifetime after setup closes. */
func (w *workspace) open(cmd *exec.Cmd) (string, error) {
	return w.listen(cmd, "projects")
}

/** Keep the library on one browser origin across template changes. */
func (w *workspace) listen(cmd *exec.Cmd, program string) (string, error) {
	return w.start(cmd, func(line string) string { return announcedURL(line, program) })
}

/** Parse the launcher's first line before sharing its URL with another library window. */
func (w *workspace) start(cmd *exec.Cmd, parse func(string) string) (string, error) {
	w.Lock()
	defer w.Unlock()
	if w.url != "" {
		return w.url, nil
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		return "", sdkFailed
	}
	if err = cmd.Start(); err != nil {
		return "", sdkFailed
	}
	ready := make(chan string, 1)
	go func() {
		reader := bufio.NewReader(output)
		line, err := reader.ReadSlice('\n')
		url := ""
		if err == nil {
			url = parse(string(line))
		}
		ready <- url
		io.Copy(io.Discard, reader)
		cmd.Wait()
		w.Lock()
		defer w.Unlock()
		if w.url == url {
			w.url = ""
		}
	}()
	select {
	case url := <-ready:
		if url != "" {
			w.url = url
			return url, nil
		}
	case <-time.After(15 * time.Second):
	}
	cmd.Process.Kill()
	return "", sdkFailed
}

func (c *controller) projects(language string) (any, error) {
	c.Lock()
	dest, engine := c.installed, c.chosen.Engine
	c.Unlock()
	if dest == "" || !engine || language != "zh" && language != "en" {
		return nil, badChoice
	}
	cmd, err := workspaceCommand(dest, language)
	if err != nil {
		return nil, err
	}
	url, err := c.work.open(cmd)
	if err != nil {
		return nil, err
	}
	return map[string]string{"url": url + "?lang=" + language}, nil
}
