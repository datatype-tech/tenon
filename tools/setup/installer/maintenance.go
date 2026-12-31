package main

import (
	"context"
	"maps"
)

/** Interactive repair and additions are restricted to the last review in this window. */
func (c *controller) maintenance(o options, repair bool, additions ...string) (progress, error) {
	return c.maintain(o, repair, false, additions)
}

/** Component changes must match the most recent reviewed installation. */
func (c *controller) maintain(o options, repair, remove bool, groups []string) (progress, error) {
	return c.reviewed(o, repair, remove, groups, false)
}

func (c *controller) reviewed(o options, repair, remove bool, groups []string, uninstall bool) (progress, error) {
	c.Lock()
	defer c.Unlock()
	if c.cancel != nil || c.installed != "" {
		return c.state, inflight
	}
	var approved []entry
	phase := "verify"
	if repair {
		if c.state.Phase != "error" || c.state.Error != invalidFiles.Error() ||
			c.state.Path != o.Path || len(c.state.broken) == 0 {
			return c.state, badChoice
		}
		approved = c.state.broken
		o = c.chosen
		phase = "rescan"
	}
	q, err := c.bundle.installed(o.Path)
	if err != nil {
		return c.state, err
	}
	if uninstall || len(groups) > 0 {
		allowed := c.state.Phase == "verified" || c.state.Phase == "repaired" ||
			c.state.Phase == "added" || c.state.Phase == "upgraded" || c.state.Phase == "removed"
		if !allowed || repair || q.Path != c.state.Path || !maps.Equal(q.Selected, c.state.Selected) {
			return c.state, badChoice
		}
		if uninstall {
			if remove || len(groups) > 0 {
				return c.state, badChoice
			}
		} else if remove {
			_, err = c.bundle.remainingGroups(q.Selected, groups)
		} else {
			_, err = additionalGroups(q.Selected, groups, c.machine)
		}
		if err != nil {
			return c.state, err
		}
		phase = "rescan"
		o = c.chosen
	}
	c.chosen = o
	c.state = progress{Phase: phase, Path: q.Path, Total: q.Size}
	ctx, cancel := context.WithCancel(context.Background())
	c.cancel = cancel
	go func() {
		defer cancel()
		update := func(state progress) {
			c.Lock()
			c.state = state
			c.Unlock()
		}
		var result progress
		var err error
		if uninstall {
			result, err = c.bundle.uninstall(ctx, q, update)
		} else if repair {
			result, err = c.bundle.repair(ctx, q, approved, update)
		} else if remove {
			result, err = c.bundle.removeGroups(ctx, q, groups, update)
		} else if len(groups) > 0 {
			result, err = c.bundle.extend(ctx, q, groups, c.machine, update)
		} else {
			result, err = c.bundle.verify(ctx, q, update)
		}
		c.Lock()
		defer c.Unlock()
		c.cancel = nil
		if err != nil {
			result.Phase, result.Error, result.Repair = "error", problem(err), repair
		}
		c.state = result
	}()
	return c.state, nil
}
