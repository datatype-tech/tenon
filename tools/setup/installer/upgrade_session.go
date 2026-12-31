package main

import (
	"context"
	"encoding/json"
	"os"
	"os/signal"
)

/** Require an exact review in the active window before permitting writes.
 * @param publish Use false to verify ownership and show the proposed transaction first.
 */
func (c *controller) transition(o options, publish bool) (progress, error) {
	c.Lock()
	defer c.Unlock()
	if c.cancel != nil || c.installed != "" {
		return c.state, inflight
	}
	if publish && (c.state.Phase != "upgradeReady" || c.state.Upgrade == nil || o.Path != c.state.Path) {
		return c.state, badChoice
	}
	p, err := c.bundle.upgradePlan(o.Path)
	if err != nil {
		return c.state, err
	}
	if publish {
		if p.info != *c.state.Upgrade {
			return c.state, changed
		}
		o = c.chosen
	}
	if p.offer(c.machine).Error != "" {
		return c.state, badChoice
	}
	c.chosen = o
	c.state = progress{Phase: "upgradeCheck", Path: p.origin.Path, Total: p.origin.Size, Upgrade: &p.info}
	ctx, cancel := context.WithCancel(context.Background())
	c.cancel = cancel
	go func() {
		defer cancel()
		result, err := c.bundle.upgrade(ctx, p, c.machine, publish, func(s progress) {
			c.Lock()
			c.state = s
			c.Unlock()
		})
		c.Lock()
		defer c.Unlock()
		c.cancel = nil
		if err != nil {
			result.Phase, result.Error = "error", problem(err)
		}
		c.state = result
	}()
	return c.state, nil
}

/** The CLI validates the same supported releases and performs the same full rescan as the window. */
func (a *archive) updateCommand(path string, publish bool) error {
	p, err := a.upgradePlan(path)
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	result, err := a.upgrade(ctx, p, detect(a), publish, func(progress) {})
	if err != nil {
		result.Phase, result.Error = "error", problem(err)
	}
	if failed := json.NewEncoder(os.Stdout).Encode(result); failed != nil {
		return failed
	}
	return err
}
