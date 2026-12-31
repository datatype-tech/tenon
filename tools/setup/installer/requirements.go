package main

import (
	"slices"
	"strconv"
	"strings"
)

type requirement struct {
	Glibc     string   `json:"glibc"`
	Libraries []string `json:"libraries"`
}

/** WSL starts only once. Query the compiler, loader and library cache inside the same distribution. */
const inspectWSL = `[ "$(uname -m)" = x86_64 ] && [ -x /lib64/ld-linux-x86-64.so.2 ] || exit 1
export LC_ALL=C
printf 'linux\n'
printf '%s\n' "$(getconf GNU_LIBC_VERSION 2>/dev/null)"
tool=$(command -v bid)
printf '%s\n' "$tool"
if [ -n "$tool" ]; then
    bid --version 2>/dev/null | head -n 1
` + checkWSLBinding + `fi
echo tenon-libraries
/sbin/ldconfig -p 2>/dev/null || true`

func parseWSL(data string, m *machine) (string, string, string) {
	header, libs, _ := strings.Cut(strings.ReplaceAll(data, "\r", ""), "tenon-libraries\n")
	lines := strings.Split(header, "\n")
	m.Available = len(lines) >= 3 && lines[0] == "linux"
	if !m.Available {
		return "", "", ""
	}
	version := ""
	if len(lines) >= 4 && strings.HasPrefix(lines[2], "/") {
		m.Location, version = lines[2], lines[3]
		m.Bindings = len(lines) >= 5 && lines[4] == "bindings"
		m.Typechecked = m.Bindings && len(lines) >= 6 && lines[5] == "typechecked"
		for _, line := range lines[4:] {
			if binder, ok := strings.CutPrefix(line, "binder=/"); ok {
				m.Binder = "/" + binder
			}
		}
	}
	return version, lines[1], libs
}

/** Compare numeric versions so 2.9 is treated as older than 2.38. */
func revision(value string) []int {
	fields := strings.Split(value, ".")
	if len(fields) < 2 || len(fields) > 3 {
		return nil
	}
	numbers := make([]int, 3)
	for i, part := range fields {
		n, err := strconv.ParseUint(part, 10, 16)
		if err != nil {
			return nil
		}
		numbers[i] = int(n)
	}
	return numbers
}

func libraries(data string) map[string]bool {
	entries := make(map[string]bool)
	for _, line := range strings.Split(data, "\n") {
		if words := strings.Fields(line); len(words) >= 4 && strings.Contains(line, "x86-64") &&
			words[len(words)-2] == "=>" {
			entries[words[0]] = true
		}
	}
	return entries
}

/** A known incompatible glibc prevents startup. An incomplete ldconfig cache is advisory only. */
func (m *machine) checkRuntime(needs map[string]requirement, libc, listing string) {
	if !m.Available || len(needs) == 0 {
		return
	}
	actual, ok := strings.CutPrefix(libc, "glibc ")
	if ok && revision(actual) != nil {
		m.Glibc = actual
	}
	m.Missing = make(map[string][]string)
	m.Minimum = make(map[string]string)
	cache := libraries(listing)
	for _, group := range []string{"engine", "bid"} {
		need, included := needs[group]
		if !included {
			continue
		}
		if revision(need.Glibc) != nil && m.Glibc != "" &&
			slices.Compare(revision(m.Glibc), revision(need.Glibc)) < 0 {
			if group == "engine" {
				m.Available = false
			} else {
				m.BidDisabled = true
			}
		}
		if len(cache) > 0 {
			for _, lib := range need.Libraries {
				if !cache[lib] {
					m.Missing[group] = append(m.Missing[group], lib)
				}
			}
		}
		if need.Glibc != "" {
			m.Minimum[group] = need.Glibc
		}
	}
}
