package main

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
)

/** Set at package time only in the installed game library. */
var builderDigest string

func companions() map[string]bool {
	_, err := fs.Stat(screens, "ui/frame-review.html")
	return map[string]bool{"builder": len(builderDigest) == 64, "reader": err == nil}
}

/** Accept only the private loopback URL printed by the bundled tool. */
var adapterURL = regexp.MustCompile(`^http://127\.0\.0\.1:([1-9][0-9]{0,4})/[A-Z2-7]{26,128}/$`)

func builderURL(line string) string {
	url := strings.TrimRight(line, "\r\n")
	match := adapterURL.FindStringSubmatch(url)
	if match == nil {
		return ""
	}
	if _, err := strconv.ParseUint(match[1], 10, 16); err != nil {
		return ""
	}
	return url
}

/** Only start the matching executable from this installation, never a browser-supplied path. */
func builderProgram(root, expected string) (string, error) {
	const limit = 32 << 20
	dir := filepath.Join(root, "Tools")
	name := "TenonDLSS"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	if info, err := os.Lstat(dir); err != nil || !info.IsDir() || len(expected) != 64 {
		return "", badPath
	}
	path := filepath.Join(dir, name)
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > limit {
		return "", badPath
	}
	file, err := os.Open(path)
	if err != nil {
		return "", badPath
	}
	defer file.Close()
	digest := sha256.New()
	written, err := io.Copy(digest, io.LimitReader(file, limit+1))
	if err != nil || written != info.Size() || hex.EncodeToString(digest.Sum(nil)) != expected {
		return "", damaged
	}
	return path, nil
}

/** Keep the builder independent of the desktop editor and preserve the library's language. */
func (c *controller) openBuilder(language string) (any, error) {
	if !c.library || language != "en" && language != "zh" {
		return nil, badChoice
	}
	file, err := builderProgram(c.installed, builderDigest)
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(file, "--no-browser", "--lang", language)
	cmd.Dir = filepath.Dir(file)
	cmd.Env = append(cmd.Environ(), "TENON_NGX_PROJECT_ID=")
	quiet(cmd)
	url, err := c.builder.start(cmd, builderURL)
	if err != nil {
		return nil, err
	}
	return map[string]string{"url": url}, nil
}
