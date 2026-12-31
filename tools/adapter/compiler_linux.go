package main

import (
	"debug/elf"
	"os"
	"os/exec"
	"path/filepath"
)

const archive = "lib/Linux_x86_64/libnvsdk_ngx.a"
const filename = "libtenon_ngx.so"

/** Honor explicit compiler paths without passing unquoted text to a shell. */
func compiler(key, fallback string) string {
	name := os.Getenv(key)
	if name == "" {
		name = fallback
	}
	path, err := exec.LookPath(name)
	if err != nil || !absolute(path) {
		return ""
	}
	return path
}

/** Use the host's native 64-bit compiler pair. */
func detect() toolchain {
	cc, cxx := compiler("CC", "cc"), compiler("CXX", "c++")
	if cc == "" || cxx == "" {
		return toolchain{}
	}
	return toolchain{label: filepath.Base(cc) + " + " + filepath.Base(cxx),
		cc: cc, cxx: cxx, link: cxx, env: environment()}
}

/** Match the shipping native adapter build with a hidden-by-default symbol table. */
func (t toolchain) steps(sdk string) []step {
	common := []string{"-O2", "-fPIC", "-fvisibility=hidden", "-Wall", "-Wextra", "-Werror",
		"-isystem", "include", "-isystem", filepath.Join(sdk, "include"), "-c"}
	compile := func(args ...string) []string { return append(args, common...) }
	return []step{
		{t.cc, compile("-std=c17", "-include", "config.h", "native/render/ngx/live.c", "-o", "live.o")},
		{t.cxx, compile("-std=c++17", "native/render/ngx/generation.cpp", "-o", "fg.o")},
		{t.link, []string{"-shared", "-Wl,--exclude-libs,ALL", "-Wl,-z,defs", "-Wl,-z,relro,-z,now",
			"-Wl,-soname," + filename, "live.o", "fg.o", filepath.Join(sdk, archive), "-ldl", "-o", filename}},
	}
}

/** Inspect the dynamic symbol table without mapping user-provided code into the process. */
func validModule(path string) bool {
	f, err := elf.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	if f.Machine != elf.EM_X86_64 || f.Type != elf.ET_DYN || f.Class != elf.ELFCLASS64 {
		return false
	}
	syms, err := f.DynamicSymbols()
	if err != nil {
		return false
	}
	for _, sym := range syms {
		if sym.Name == "tenon_ngx_live" && sym.Section != elf.SHN_UNDEF && elf.ST_TYPE(sym.Info) == elf.STT_FUNC {
			return true
		}
	}
	return false
}

/** Console suppression is only needed on Windows. */
func quiet(cmd *exec.Cmd) {}
