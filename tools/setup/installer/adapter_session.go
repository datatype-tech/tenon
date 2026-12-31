package main

import (
	"os"
	"path/filepath"
	"runtime"
)

type adapterSession struct {
	choice         localAdapter
	picking        bool
	outcome        string
	revision       uint64
	changedRuntime bool
}

type runtimeReport struct {
	Source  string        `json:"source"`
	Files   []runtimeFile `json:"files,omitempty"`
	Changed bool          `json:"changed,omitempty"`
}

type adapterReport struct {
	Runtime  runtimeReport     `json:"runtime"`
	Source   string            `json:"source"`
	File     string            `json:"file"`
	Hash     string            `json:"hash,omitempty"`
	Outcome  string            `json:"outcome,omitempty"`
	Picking  bool              `json:"picking"`
	Revision uint64            `json:"revision"`
	Games    map[string]string `json:"games"`
}

/** One adapter can serve the entire library. Avoid re-reading the file once per game.
 * The browser receives a basename and digest only. It cannot suggest a module path.
 */
func (c *controller) adapterInfo() adapterReport {
	m := c.module
	out := adapterReport{Source: "automatic", File: "libtenon_ngx.so", Outcome: m.outcome,
		Picking: m.picking, Revision: m.revision, Games: make(map[string]string)}
	if runtime.GOOS == "windows" {
		out.File = "tenon_ngx.dll"
	}
	state := ""
	if m.choice.path != "" {
		out.Source, out.File, out.Hash = "session", filepath.Base(m.choice.path), m.choice.id()
		state = m.choice.moduleState("")
		if state != "present" {
			out.Outcome = "changed"
			c.tested = nil
		}
	} else if os.Getenv("TENON_NGX_MODULE_PATH") != "" {
		out.Source = "environment"
	}
	out.Runtime.Source = "automatic"
	if r := m.choice.features; r != nil {
		out.Runtime.Source = "session"
		out.Runtime.Files = r.files
		out.Runtime.Changed = m.changedRuntime || !r.unchanged(false)
		if out.Runtime.Changed {
			c.module.changedRuntime = true
			state = "invalid"
			c.tested = nil
		}
	} else if os.Getenv("TENON_NGX_RUNTIME_DIR") != "" {
		out.Runtime.Source = "environment"
	}
	for _, game := range games {
		if file, err := c.application(game.Project); err == nil {
			status := state
			if status == "" {
				status = adapterState(file)
			}
			if status != "" {
				out.Games[game.Project] = status
			}
		}
	}
	return out
}

func (c *controller) adapterStatus() adapterReport {
	c.Lock()
	defer c.Unlock()
	return c.adapterInfo()
}

/** Changing DLLs invalidates every mode tested against the old driver session. */
func (c *controller) replaceAdapter(choice localAdapter) {
	if choice.features != c.module.choice.features {
		c.module.changedRuntime = false
	}
	c.module.choice = choice
	c.module.outcome = ""
	c.module.revision++
	c.tested = nil
}

/** Revalidate before a device check, configured game or benchmark starts. A modified
 * session file invalidates the entire library, even if its timestamp was preserved.
 */
func (c *controller) adapterReady(file string) bool {
	m := &c.module
	if m.changedRuntime || !m.choice.features.unchanged(true) {
		m.changedRuntime = true
		c.tested = nil
		return false
	}
	if m.choice.moduleState(file) == "present" {
		return true
	}
	if m.choice.path != "" {
		c.tested = nil
	}
	return false
}

/** Reserve the library during native selection. The HTTP request returns immediately,
 * so taking time to navigate the file dialog cannot hit the server's write timeout.
 */
func (c *controller) adapterAction(action, language string, pick func(string) (string, string)) (adapterReport, error) {
	c.Lock()
	defer c.Unlock()
	if !c.library || (language != "zh" && language != "en") {
		return adapterReport{}, badChoice
	}
	if action == "adapter-status" {
		return c.adapterInfo(), nil
	}
	if c.cancel != nil || c.module.picking {
		return adapterReport{}, inflight
	}
	for _, state := range c.players {
		if state == "running" {
			return adapterReport{}, inflight
		}
	}
	selected := c.module.choice
	switch action {
	case "adapter-reset":
		c.replaceAdapter(localAdapter{features: selected.features})
		return c.adapterInfo(), nil
	case "runtime-reset":
		selected.features = nil
		c.replaceAdapter(selected)
		return c.adapterInfo(), nil
	case "adapter-pick", "runtime-pick":
		if pick == nil {
			return adapterReport{}, badChoice
		}
	default:
		return adapterReport{}, badChoice
	}
	c.module.picking = true
	c.module.outcome = ""
	go func() {
		path, status := pick(language)
		if status == "" {
			if action == "runtime-pick" {
				var ok bool
				if selected.features, ok = identifyRuntime(path); !ok {
					status = "invalid-runtime"
				}
			} else if module, ok := identifyAdapter(path); ok {
				selected.path, selected.hash = module.path, module.hash
			} else {
				status = "invalid"
			}
		} else if action == "runtime-pick" && status == "unavailable" {
			status = "unavailable-runtime"
		}
		c.Lock()
		defer c.Unlock()
		c.module.picking = false
		if status == "" {
			c.replaceAdapter(selected)
		} else {
			c.module.outcome = status
		}
	}()
	return c.adapterInfo(), nil
}
