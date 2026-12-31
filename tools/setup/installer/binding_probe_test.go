package main

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

const testCompiler = `if [ "$1" = "--version" ]; then echo 'bid 0.5.0 (LLVM 18.1.3)'; exit 0; fi
[ "$*" = "check main.bid --no-cache -q" ] && [ -s main.bid ] && [ -s probe.bid ]`

/** The generated fixture and cleanup must work in paths with spaces on both lookup paths. */
func TestBindingProbe(t *testing.T) {
	if runtime.GOOS != "linux" || runtime.GOARCH != "amd64" {
		t.Skip("Linux compiler discovery")
	}
	dir := filepath.Join(t.TempDir(), "SDK Tools 工具")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	compiler := filepath.Join(dir, "bid")
	binder := filepath.Join(dir, "bid-bind")
	write := func(path, content string) {
		if err := os.WriteFile(path, []byte("#!/bin/sh\n"+content+"\n"), 0755); err != nil {
			t.Fatal(err)
		}
	}
	write(compiler, testCompiler)
	t.Setenv("BID", compiler)
	t.Setenv("PATH", dir+":"+os.Getenv("PATH"))
	t.Setenv("TMPDIR", t.TempDir())
	kit := &archive{index: index{Compiler: "0.5.0"}}
	c := session(kit, detect(kit))
	for _, test := range []struct{ generated, good bool }{
		{false, false}, {true, false}, {true, true}, {false, false},
	} {
		good := test.good
		compilerBody := testCompiler
		if !good {
			compilerBody += "\nexit 1"
		}
		write(compiler, compilerBody)
		script := "exit 1"
		if test.generated {
			script = `read -r sample symbol abi
printf '"%s", "%s"\n' "$symbol" "$abi" > "$3"`
		}
		write(binder, script)
		res, err := c.request("detect", json.NewDecoder(strings.NewReader("{}")))
		m := res.(machine)
		if err != nil || m.Binder != binder || m.Bindings != test.generated || m.Typechecked != good ||
			m.Compatible != good || c.machine.Compatible != good {
			t.Fatalf("rescan failed %+v %v", m, err)
		}
		if c.chosen.selectGroups(c.machine)["bid"] == good {
			t.Fatal("unexpected automatic SDK selection")
		}
		data, err := exec.Command("/bin/sh", "-c", inspectWSL).Output()
		if err != nil {
			t.Fatal(err)
		}
		var w machine
		parseWSL(string(data), &w)
		if w.Binder != binder || w.Bindings != test.generated || w.Typechecked != good {
			t.Fatalf("WSL binder selection %+v", w)
		}
		files, err := os.ReadDir(os.Getenv("TMPDIR"))
		if err != nil || len(files) != 0 {
			t.Fatal("probe left temporary data", files, err)
		}
	}
	_, c.cancel = context.WithCancel(context.Background())
	defer c.cancel()
	if _, err := c.refreshMachine(); err != inflight {
		t.Fatal("rescan while installing")
	}
}

/** Verify the distributed SDK's actual output when the build machine has Bid installed. */
func TestLocalBinder(t *testing.T) {
	compiler, err := exec.LookPath("bid")
	if runtime.GOOS != "linux" || err != nil {
		t.Skip("native compiler unavailable")
	}
	tool := bindingTool(compiler)
	if tool == "" {
		t.Skip("standalone compiler")
	}
	if bound, checked := inspectTools(context.Background(), compiler, tool); !bound || !checked {
		t.Fatalf("fixture check failed: %q %q, generated %v, checked %v", compiler, tool, bound, checked)
	}
	invalid := filepath.Join(t.TempDir(), "bid-bind")
	body := "#!/bin/sh\nprintf '%s\\n' '// " + signature + "' 'var sample(a) => missing(a);' > \"$3\"\n"
	if err := os.WriteFile(invalid, []byte(body), 0755); err != nil {
		t.Fatal(err)
	}
	if bound, checked := inspectTools(context.Background(), compiler, invalid); !bound || checked {
		t.Fatal("a signature alone cannot establish that the generated binding type checks")
	}
}
