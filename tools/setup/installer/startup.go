package main

import "context"

/** Open the local UI while WSL or Bid starts. Only the non-interactive summary is
 * available before the compatibility check has made the initial component choice.
 */
type startupScan struct {
	done    chan struct{}
	stop    context.CancelFunc
	aborted bool
}

func graphical(a *archive, language string) *controller {
	seed := machineInfo(a)
	if language != "" {
		seed.Locale = language
	}
	return scanning(a, seed, inspectMachine)
}

func scanning(a *archive, seed machine, inspect func(context.Context, *archive, machine) machine) *controller {
	c := session(a, seed)
	ctx, stop := context.WithCancel(context.Background())
	scan := &startupScan{done: make(chan struct{}), stop: stop}
	c.startup = scan
	go func() {
		defer close(scan.done)
		defer stop()
		result := inspect(ctx, a, seed)
		c.Lock()
		defer c.Unlock()
		if ctx.Err() != nil {
			scan.aborted = true
			return
		}
		c.machine = result
		c.chosen = result.defaults()
	}()
	return c
}

/** The window can switch languages or close during the scan, but never install from stale defaults. */
func (c *controller) readyFor(action string) bool {
	scan := c.startup
	if scan == nil {
		return true
	}
	if action == "exit" {
		scan.stop()
		return true
	}
	<-scan.done
	return !scan.aborted
}

func (c *controller) summary() map[string]string {
	c.Lock()
	defer c.Unlock()
	return map[string]string{"platform": c.machine.Platform, "version": c.machine.Version, "locale": c.chosen.Language}
}
