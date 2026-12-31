package main

import (
	"os/exec"
	"runtime"
	"strings"
	"testing"
)

func TestRequirements(t *testing.T) {
	requirements := map[string]requirement{
		"engine": {Glibc: "2.38", Libraries: []string{"libc.so.6", "libvulkan.so.1"}},
		"bid":    {Glibc: "2.39", Libraries: []string{"libedit.so.2"}},
	}
	libraryList := "libc.so.6 (libc6,x86-64) => /lib/libc.so.6\n" +
		"libvulkan.so.1 (libc6) => /lib32/libvulkan.so.1\n"
	for _, test := range []struct {
		value       string
		engine, bid bool
	}{
		{"2.9", false, false}, {"2.37.9", false, false}, {"2.38", true, false},
		{"2.38.0", true, false}, {"2.39", true, true}, {"3.0", true, true},
		{"", true, true}, {"unavailable", true, true}, {"2.39.bad", true, true},
	} {
		m := machine{Available: true, Locale: "en"}
		m.checkRuntime(requirements, "glibc "+test.value, libraryList)
		if m.Available != test.engine || m.BidDisabled == test.bid ||
			strings.Join(m.Missing["engine"], ",") != "libvulkan.so.1" ||
			strings.Join(m.Missing["bid"], ",") != "libedit.so.2" {
			t.Fatalf("glibc %v gave %+v", test.value, m)
		}
		if test.engine {
			config := m.defaults()
			if config.selectGroups(m)["bid"] != test.bid {
				t.Fatal("an unavailable Bid was selected")
			}
			if !test.bid {
				config.Bid = "install"
				if config.estimate(m).Error != "options" {
					t.Fatal("manually requested an incompatible SDK")
				}
			}
		}
	}
	m := machine{Available: true}
	m.checkRuntime(requirements, "glibc 2.40", "")
	if len(m.Missing) != 0 {
		t.Fatal("an unknown cache must not imply missing libraries")
	}
}

func TestRequirementWSL(t *testing.T) {
	header := "linux\r\nglibc 2.39\r\n/usr/bin/bid\r\nbid 0.5.0 (LLVM 18.1.3)\r\nbindings\r\ntypechecked\r\nbinder=/usr/bin/bid-bind\r\n"
	m := machine{}
	version, libc, list := parseWSL(header+"tenon-libraries\r\nitems", &m)
	if !m.Available || !m.Bindings || !m.Typechecked || m.Binder != "/usr/bin/bid-bind" || m.Location != "/usr/bin/bid" ||
		!strings.HasPrefix(version, "bid 0.5.0") || libc != "glibc 2.39" || list != "items" {
		t.Fatalf("unexpected WSL report %+v", m)
	}
	empty := machine{}
	version, _, _ = parseWSL("linux\nglibc 2.38\n\ntenon-libraries", &empty)
	if !empty.Available || empty.Bindings || version != "" {
		t.Fatal("a missing compiler must not disable engine installation")
	}
	var bad machine
	parseWSL("WSL is not installed", &bad)
	if bad.Available {
		t.Fatal("false WSL detection")
	}
}

func TestRequirementShell(t *testing.T) {
	if runtime.GOOS != "linux" || runtime.GOARCH != "amd64" {
		t.Skip("WSL probe uses an x64 Linux shell")
	}
	data, err := exec.Command("/bin/sh", "-c", inspectWSL).Output()
	if err != nil {
		t.Fatal(err)
	}
	var m machine
	_, libc, listing := parseWSL(strings.TrimSpace(string(data)), &m)
	if !m.Available || !strings.HasPrefix(libc, "glibc ") || !libraries(listing)["libc.so.6"] {
		t.Fatalf("failed to identify local runtime %q", libc)
	}
}
