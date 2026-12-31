package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

/** A native file dialog is the only source of a session adapter. The launcher never
 * loads this file. The user must choose a trusted build and request a device probe.
 */
type localAdapter struct {
	path     string
	hash     [sha256.Size]byte
	features *localRuntime
}

/** Reject the wrong target architecture or a vendor runtime selected by mistake.
 * Matching the container header and export name does not authenticate its publisher.
 */
func adapterHeader(file *os.File, platform string) bool {
	var data [64]byte
	if _, err := file.ReadAt(data[:], 0); err != nil {
		return false
	}
	order := binary.LittleEndian
	if platform == "linux" {
		return bytes.Equal(data[:6], []byte("\x7fELF\x02\x01")) &&
			order.Uint16(data[16:]) == 3 && order.Uint16(data[18:]) == 62
	}
	if platform != "windows" || string(data[:2]) != "MZ" {
		return false
	}
	var head [26]byte
	offset := int64(order.Uint32(data[60:]))
	_, err := file.ReadAt(head[:], offset)
	return err == nil && string(head[:4]) == "PE\x00\x00" && order.Uint16(head[4:]) == 0x8664 &&
		order.Uint16(head[22:])&0x2000 != 0 && order.Uint16(head[24:]) == 0x20b
}

/** Hash once per explicit launch. Check for the ABI name even across read boundaries. */
func identifyAdapter(path string) (localAdapter, bool) {
	var empty localAdapter
	if !validModulePath(path) || strings.ContainsAny(path, "\r\n\x00") {
		return empty, false
	}
	ext := strings.ToLower(filepath.Ext(path))
	if runtime.GOOS == "windows" && ext != ".dll" || runtime.GOOS == "linux" && ext != ".so" {
		return empty, false
	}
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		return empty, false
	}
	file, err := os.Open(path)
	if err != nil {
		return empty, false
	}
	defer file.Close()
	before, err := file.Stat()
	if err != nil || !os.SameFile(info, before) || !adapterHeader(file, runtime.GOOS) {
		return empty, false
	}
	hash := sha256.New()
	symbol := []byte("tenon_ngx_live\x00")
	buffer := make([]byte, 64<<10)
	keep := 0
	found := false
	var total int64
	for {
		n, readErr := file.Read(buffer[keep:])
		end := n + keep
		hash.Write(buffer[keep:end])
		total += int64(n)
		if !found {
			found = bytes.Contains(buffer[:end], symbol)
			keep = min(end, len(symbol)-1)
			copy(buffer, buffer[end-keep:end])
		}
		if readErr != nil {
			if readErr != io.EOF {
				return empty, false
			}
			break
		}
	}
	after, err := file.Stat()
	if err != nil || !found || total != before.Size() || !before.ModTime().Equal(after.ModTime()) {
		return empty, false
	}
	return localAdapter{path: path, hash: [sha256.Size]byte(hash.Sum(nil))}, true
}

func (a localAdapter) id() string {
	if a.path == "" {
		return ""
	}
	return hex.EncodeToString(a.hash[:])
}

func (a localAdapter) state(file string) string {
	if !a.features.unchanged(true) {
		return "invalid"
	}
	return a.moduleState(file)
}

func (a localAdapter) moduleState(file string) string {
	if a.path == "" {
		return adapterState(file)
	}
	if current, ok := identifyAdapter(a.path); !ok || current.hash != a.hash {
		return "invalid"
	}
	return "present"
}

/** Child-specific overrides must never change the parent environment or the editor. */
func (a localAdapter) configure(cmd *exec.Cmd) {
	if a.path != "" {
		cmd.Env = append(cmd.Environ(), "TENON_NGX_MODULE_PATH="+a.path)
	}
	if a.features != nil {
		cmd.Env = append(cmd.Environ(), "TENON_NGX_RUNTIME_DIR="+a.features.dir)
	}
}

type adapterKey struct{}

/** A device check or benchmark keeps the same selection throughout its subprocesses. */
func withAdapter(ctx context.Context, adapter localAdapter) context.Context {
	return context.WithValue(ctx, adapterKey{}, adapter)
}

func fromContext(ctx context.Context) localAdapter {
	adapter, _ := ctx.Value(adapterKey{}).(localAdapter)
	return adapter
}
