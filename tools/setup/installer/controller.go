package main

import (
	"context"
	"errors"
	"os/exec"
	"sync"
	"time"
)

var inflight = errors.New("busy")

type controller struct {
	sync.Mutex
	startup   *startupScan
	library   bool
	preferred string
	catalog   []gameEntry
	players   gameStates
	bench     benchReport
	capture   captureReport
	tested    map[deviceKey]*deviceResult
	module    adapterSession
	work      workspace
	builder   workspace
	bundle    *archive
	machine   machine
	state     progress
	installed string
	chosen    options
	cancel    context.CancelFunc
	quit      chan struct{}
	last      time.Time
}

/** Create an installation session for the selected bundle and machine. */
func session(a *archive, m machine) *controller {
	return &controller{bundle: a, machine: m, chosen: m.defaults(), quit: make(chan struct{}, 1), last: time.Now(),
		state: progress{Phase: "setup"}}
}

/** Replace the environment snapshot only while no installation or maintenance task owns it. */
func (c *controller) refreshMachine() (machine, error) {
	c.Lock()
	defer c.Unlock()
	if c.cancel != nil || c.installed != "" {
		return c.machine, inflight
	}
	c.machine = detect(c.bundle)
	c.chosen.Engine = c.machine.Available
	c.chosen.Bid = "auto"
	return c.machine, nil
}

func (c *controller) status() progress {
	c.Lock()
	defer c.Unlock()
	return c.state
}

/** Acquire the single install slot before the browser can start a second extraction. */
func (c *controller) begin(o options) (progress, error) {
	c.Lock()
	defer c.Unlock()
	if c.cancel != nil || c.installed != "" {
		return c.state, inflight
	}
	q := o.estimate(c.machine)
	if q.Error != "" {
		return c.state, errors.New(q.Error)
	}
	c.chosen = o
	c.state = progress{Phase: "extract", Total: q.Size}
	ctx, cancel := context.WithCancel(context.Background())
	c.cancel = cancel
	go func() {
		defer cancel()
		err := c.bundle.install(ctx, c.machine, o, func(state progress) {
			c.Lock()
			defer c.Unlock()
			c.state = state
			if state.Phase == "done" {
				c.installed = q.Path
			}
		})
		c.Lock()
		defer c.Unlock()
		c.cancel = nil
		if err != nil {
			c.state = progress{Phase: "error", Error: problem(err)}
		}
	}()
	return c.state, nil
}

/** Serialize checks and writes. A successful check has no launch privileges. */
func (c *controller) check(o options) (progress, error) {
	return c.maintenance(o, false)
}

func (c *controller) action(name, language string) error {
	c.Lock()
	defer c.Unlock()
	switch name {
	case "cancel":
		if (c.state.Phase == "extract" || c.state.Phase == "verify" ||
			c.state.Phase == "repair" || c.state.Phase == "adding" || c.state.Phase == "upgradeCheck" ||
			c.state.Phase == "updating" || c.state.Phase == "rescan") && c.cancel != nil {
			c.cancel()
			return nil
		}
	case "exit":
		if c.cancel == nil {
			select {
			case c.quit <- struct{}{}:
			default:
			}
			return nil
		}
	case "folder":
		if c.installed != "" {
			return openFolder(c.installed)
		}
	default:
		file, err := c.application(name)
		if err != nil {
			return err
		}
		if gameFolder(name) == "" {
			return launchLocalized(file, language)
		}
		cmd, err := gameCommand(file, name, language)
		if err != nil {
			return err
		}
		return detached(cmd)
	}
	return inflight
}

func launch(file string, args ...string) error {
	return detached(exec.Command(file, args...))
}

func detached(cmd *exec.Cmd) error {
	if err := cmd.Start(); err != nil {
		return err
	}
	go cmd.Wait()
	return nil
}
