package main

import (
	"bytes"
	"context"
	"debug/pe"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"time"
)

const archive = "lib/Windows_x86_64/x64/nvsdk_ngx_d.lib"
const filename = "tenon_ngx.dll"

var sdkVersion = regexp.MustCompile(`^10\.0\.[0-9]{5}\.[0-9]+$`)

/** Keep console programs in the background while the UI reports results. */
func quiet(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
}

/** Resolve the VS installation without passing project or folder names through cmd.exe. */
func visualStudio(base string) string {
	if path := os.Getenv("VCToolsInstallDir"); absolute(path) {
		return path
	}
	vswhere := filepath.Join(base, "Microsoft Visual Studio", "Installer", "vswhere.exe")
	if !absolute(vswhere) || !regular(vswhere) {
		return ""
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, vswhere, "-latest", "-products", "*", "-utf8", "-requires",
		"Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath")
	cmd.Env = environment()
	quiet(cmd)
	out, err := cmd.Output()
	root := strings.TrimSpace(strings.TrimPrefix(string(out), "\uFEFF"))
	if err != nil || !absolute(root) {
		return ""
	}
	v, err := os.ReadFile(filepath.Join(root, "VC", "Auxiliary", "Build", "Microsoft.VCToolsVersion.default.txt"))
	name := strings.TrimSpace(strings.TrimPrefix(string(v), "\uFEFF"))
	if err != nil || !semver.MatchString(name) {
		return ""
	}
	return filepath.Join(root, "VC", "Tools", "MSVC", name)
}

/** Use the newest Windows kit that has both the headers and x64 import libraries. */
func windowsKit(root string) (string, string) {
	if !absolute(root) {
		return "", ""
	}
	versions, _ := os.ReadDir(filepath.Join(root, "Include"))
	for _, v := range slices.Backward(versions) {
		if !v.IsDir() || !sdkVersion.MatchString(v.Name()) {
			continue
		}
		inc := filepath.Join(root, "Include", v.Name())
		lib := filepath.Join(root, "Lib", v.Name())
		if regular(filepath.Join(inc, "um", "Windows.h")) && regular(filepath.Join(inc, "ucrt", "corecrt.h")) &&
			regular(filepath.Join(inc, "shared", "winapifamily.h")) && regular(filepath.Join(lib, "um/x64/kernel32.lib")) &&
			regular(filepath.Join(lib, "ucrt/x64/ucrt.lib")) {
			return inc, lib
		}
	}
	return "", ""
}

/** Accept a configured x64 developer prompt or discover a local VS C++ toolset. */
func detect() toolchain {
	if strings.EqualFold(os.Getenv("VSCMD_ARG_TGT_ARCH"), "x64") && os.Getenv("INCLUDE") != "" && os.Getenv("LIB") != "" {
		cl, err := exec.LookPath("cl.exe")
		if err == nil && absolute(cl) {
			if ready := msvc(filepath.Dir(cl), environment()); ready.cc != "" {
				return ready
			}
		}
	}
	base := os.Getenv("ProgramFiles(x86)")
	root := visualStudio(base)
	kit := os.Getenv("WindowsSdkDir")
	if kit == "" {
		kit = filepath.Join(base, "Windows Kits", "10")
	}
	inc, lib := windowsKit(kit)
	if inc == "" || !absolute(root) || !regular(filepath.Join(root, "lib/x64/msvcrt.lib")) {
		return toolchain{}
	}
	env := environment()
	env = append(env, "INCLUDE="+strings.Join([]string{filepath.Join(root, "include"),
		filepath.Join(inc, "ucrt"), filepath.Join(inc, "um"), filepath.Join(inc, "shared")}, ";"))
	env = append(env, "LIB="+strings.Join([]string{filepath.Join(root, "lib/x64"),
		filepath.Join(lib, "ucrt/x64"), filepath.Join(lib, "um/x64")}, ";"))
	return msvc(filepath.Join(root, "bin/Hostx64/x64"), env)
}

/** Both compiler front ends share the same cl.exe and link.exe directory. */
func msvc(bin string, env []string) toolchain {
	cl, link := filepath.Join(bin, "cl.exe"), filepath.Join(bin, "link.exe")
	if !regular(cl) || !regular(link) {
		return toolchain{}
	}
	return toolchain{label: "MSVC x64", cc: cl, cxx: cl, link: link, env: env}
}

/** Build the C and C++ translation units separately using the dynamic MSVC runtime. */
func (t toolchain) steps(sdk string) []step {
	common := []string{"/nologo", "/O2", "/MD", "/c", "/utf-8", "/I.", "/Iinclude", "/I", filepath.Join(sdk, "include")}
	compile := func(args ...string) []string { return append(args, common...) }
	return []step{
		{t.cc, compile("/std:c17", "/FIconfig.h", "/Folive.obj", `native\render\ngx\live.c`)},
		{t.cxx, compile("/std:c++17", "/EHsc", "/Fogeneration.obj", `native\render\ngx\generation.cpp`)},
		{t.link, []string{"/nologo", "/dll", "/machine:x64", "/out:" + filename, "/dynamicbase", "/nxcompat",
			"/highentropyva", "/opt:ref", "/opt:icf", "live.obj", "generation.obj", filepath.Join(sdk, archive),
			"kernel32.lib", "advapi32.lib", "shlwapi.lib", "version.lib", "user32.lib", "uuid.lib", "wintrust.lib",
			"crypt32.lib", "shell32.lib", "psapi.lib", "ole32.lib", "oleaut32.lib", "dxguid.lib"}},
	}
}

/** Check the x64 DLL and the named export in its export directory without loading the code. */
func validModule(path string) bool {
	f, err := pe.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	header, ok := f.OptionalHeader.(*pe.OptionalHeader64)
	if !ok || f.Machine != pe.IMAGE_FILE_MACHINE_AMD64 || f.Characteristics&pe.IMAGE_FILE_DLL == 0 {
		return false
	}
	table := header.DataDirectory[pe.IMAGE_DIRECTORY_ENTRY_EXPORT]
	for _, section := range f.Sections {
		start := table.VirtualAddress - section.VirtualAddress
		end := uint64(start) + uint64(table.Size)
		if table.VirtualAddress < section.VirtualAddress || end > uint64(section.Size) {
			continue
		}
		data, err := section.Data()
		return err == nil && end <= uint64(len(data)) && bytes.Contains(data[start:end], []byte("tenon_ngx_live\x00"))
	}
	return false
}
