package main

import (
	"bytes"
	"context"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const checkSource = `private var api = import("probe");
private var math = import("std.math");
private var json = import("std.json");

var main() => {
    const value = json.from_integer(api.sample(7));
    return math.finite(value.number()) ? 0 : 1;
}
`
const fixture = "sample tenon_setup_read i32(i32)\n"
const signature = `"tenon_setup_read", "i32(i32)"`

/** Match the resolved compiler directory used by CMake, including symlinked installations. */
func bindingTool(compiler string) string {
	real, _ := filepath.EvalSymlinks(compiler)
	for _, path := range []string{real, compiler} {
		if filepath.IsAbs(path) {
			if candidate, err := exec.LookPath(filepath.Join(filepath.Dir(path), "bid-bind")); err == nil {
				return candidate
			}
		}
	}
	if path, err := exec.LookPath("bid-bind"); err == nil && filepath.IsAbs(path) {
		return path
	}
	return ""
}

/** Generate a temporary module and check a client with the detected compiler and standard library.
 * @return Whether the binding matches and whether the importer passed static checking.
 */
func inspectTools(parent context.Context, compiler, binder string) (bool, bool) {
	if binder == "" {
		return false, false
	}
	dir, err := os.MkdirTemp("", "tenon-bind-")
	if err != nil {
		return false, false
	}
	defer os.RemoveAll(dir)
	ctx, cancel := context.WithTimeout(parent, 4*time.Second)
	defer cancel()
	if !bindingWorks(ctx, dir, binder) {
		return false, false
	}
	if os.WriteFile(filepath.Join(dir, "main.bid"), []byte(checkSource), 0600) != nil {
		return true, false
	}
	cmd := exec.CommandContext(ctx, compiler, "check", "main.bid", "--no-cache", "-q")
	cmd.Dir = dir
	cmd.WaitDelay = time.Second
	quiet(cmd)
	var status checkOutput
	cmd.Stdout = &status
	return true, cmd.Run() == nil && !bool(status)
}

/** A program that always prints a version string has not honoured the quiet check command. */
type checkOutput bool

func (seen *checkOutput) Write(data []byte) (int, error) {
	if len(data) > 0 {
		*seen = true
	}
	return len(data), nil
}

/** Reject empty, linked, oversized or incomplete output before passing it to Bid. */
func bindingWorks(ctx context.Context, dir, path string) bool {
	out := filepath.Join(dir, "probe.bid")
	cmd := exec.CommandContext(ctx, path, "/dev/stdin", "-o", out)
	cmd.Dir = dir
	cmd.Stdin = strings.NewReader(fixture)
	cmd.WaitDelay = time.Second
	quiet(cmd)
	if cmd.Run() != nil {
		return false
	}
	st, err := os.Lstat(out)
	if err != nil || !st.Mode().IsRegular() || st.Size() > 4096 {
		return false
	}
	f, err := os.Open(out)
	if err != nil {
		return false
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, 4097))
	return err == nil && len(data) <= 4096 && bytes.Contains(data, []byte(signature))
}

/** Use the same interface and output check in the selected Linux environment on Windows. */
const checkWSLBinding = `
    binder=
    for path in "$(readlink -f "$tool")" "$tool"; do
        candidate="$(dirname "$path")/bid-bind"
        if [ -f "$candidate" ] && [ -x "$candidate" ]; then binder=$candidate; break; fi
    done
    if [ -z "$binder" ]; then binder=$(command -v bid-bind); fi
    case "$binder" in
        /*)
            (
                tmp=$(mktemp -d /tmp/tenon-bind.XXXXXXXX) || exit 1
                trap 'rm -f "$tmp/probe.bid" "$tmp/main.bid" "$tmp/report"; rmdir "$tmp" 2>/dev/null' EXIT
                cd "$tmp" || exit 1
                printf '%s' '` + fixture + `' | timeout 3 "$binder" /dev/stdin -o "$tmp/probe.bid" >/dev/null 2>&1 || exit 1
                [ -f probe.bid ] && [ ! -L probe.bid ] && [ "$(wc -c <probe.bid)" -le 4096 ] &&
                    grep -Fq '` + signature + `' probe.bid || exit 1
                echo bindings
                printf '%s' '` + checkSource + `' >main.bid || exit 1
                timeout 2 "$tool" check main.bid --no-cache -q >report 2>/dev/null && [ ! -s report ] && echo typechecked
            )
            printf 'binder=%s\n' "$binder" ;;
    esac
`
