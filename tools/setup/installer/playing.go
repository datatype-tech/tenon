package main

/** Follow the native process so the library can re-enable play when a game exits. */
type gameStates map[string]string

func (c *controller) playGame(name, language string) (gameStates, error) {
	return c.playConfigured(name, language, nil)
}

/** Apply only a profile checked with this exact game during the current session. */
func (c *controller) playConfigured(name, language string, device *devicePlan) (gameStates, error) {
	c.Lock()
	defer c.Unlock()
	if gameFolder(name) == "" || !c.library || language != "en" && language != "zh" {
		return nil, badChoice
	}
	if c.cancel != nil || c.module.picking {
		return nil, inflight
	}
	if c.players[name] == "running" {
		return c.snapshotGames(), nil
	}
	file, err := c.application(name)
	if err != nil {
		return nil, err
	}
	var extra []string
	if device != nil {
		if c.tested[deviceKey{name, *device}] == nil || !c.adapterReady(file) {
			return nil, badChoice
		}
		extra, err = device.arguments()
		if err != nil {
			return nil, err
		}
	}
	cmd, err := gameCommand(file, name, language)
	if err != nil {
		return nil, err
	}
	cmd.Args = append(cmd.Args, extra...)
	if device != nil {
		c.module.choice.configure(cmd)
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	if c.players == nil {
		c.players = make(gameStates)
	}
	c.players[name] = "running"
	go func() {
		err := cmd.Wait()
		c.Lock()
		defer c.Unlock()
		if err != nil {
			c.players[name] = "stopped"
			if device != nil {
				delete(c.tested, deviceKey{name, *device})
				c.players[name] = "graphics"
			}
		} else {
			delete(c.players, name)
		}
	}()
	return c.snapshotGames(), nil
}

/** Return a copy. A game can exit while the browser response is being encoded. */
func (c *controller) snapshotGames() gameStates {
	games := make(gameStates, len(c.players))
	for name, status := range c.players {
		games[name] = status
	}
	return games
}

/** Open the full library with the same language and highlighted game as setup. */
func (c *controller) showGames(game, language string) error {
	c.Lock()
	defer c.Unlock()
	if c.library || gameFolder(game) == "" || !c.chosen.hasGame(game) || language != "en" && language != "zh" {
		return badChoice
	}
	file, err := c.application("library")
	if err != nil {
		return err
	}
	return launch(file, "--lang", language, "--game", game)
}
