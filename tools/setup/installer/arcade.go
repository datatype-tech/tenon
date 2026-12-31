package main

import (
	_ "embed"
	"encoding/json"
	"flag"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

/** Keep the application folders and localized labels identical to the web catalog. */
type gameEntry struct {
	Project  string `json:"project"`
	Name     string `json:"name"`
	Title    string `json:"title"`
	Genre    string `json:"genre"`
	Category string `json:"category"`
	Controls string `json:"controls"`
	Keys     string `json:"keys"`
}

//go:embed games.json
var gamesData []byte

var games = gameCatalog()

func gameCatalog() []gameEntry {
	var result []gameEntry
	if json.Unmarshal(gamesData, &result) != nil || len(result) == 0 {
		panic("invalid built-in game catalog")
	}
	return result
}

func gameFolder(id string) string {
	for _, game := range games {
		if game.Project == id {
			return game.Name
		}
	}
	return ""
}

/** The installed launcher uses only its own directory and never opens the setup archive. */
func arcade() error {
	noBrowser := flag.Bool("no-browser", false, "print the local library URL without opening it")
	language := flag.String("lang", locale(), "initial language (zh or en)")
	preferred := flag.String("game", games[0].Project, "highlight one installed game")
	flag.Parse()
	if flag.NArg() != 0 || gameFolder(*preferred) == "" || *language != "zh" && *language != "en" {
		return badChoice
	}
	file, err := os.Executable()
	if err != nil {
		return err
	}
	c := session(nil, machine{Locale: *language})
	c.library = true
	c.preferred = *preferred
	c.installed = filepath.Dir(file)
	if q, _, _, err := receiptAt(c.installed); err == nil && q.Selected["games"] && partialGames(q.Selected) {
		c.catalog = titleCatalog(q.Selected)
		ids := make([]string, 0, len(c.catalog))
		for _, g := range c.catalog {
			ids = append(ids, g.Project)
		}
		if len(ids) == 0 {
			return badChoice
		}
		c.chosen.Titles = strings.Join(ids, ",")
		if !c.chosen.hasGame(c.preferred) {
			c.preferred = ids[0]
		}
	}
	return c.serve(!*noBrowser)
}

/** Serve the installed projects, excluding every installation and maintenance operation. */
func (c *controller) libraryRequest(action string, dec *json.Decoder) (any, error) {
	switch action {
	case "capture", "capture-stop", "capture-status":
		return c.frameAction(action, dec)
	case "benchmark", "benchmark-stop", "benchmark-status":
		return c.benchAction(action, dec)
	}
	var input struct {
		Device   *devicePlan `json:"device"`
		Game     string      `json:"game"`
		Language string      `json:"language"`
	}
	if !readRequest(dec, &input) || input.Device != nil && action != "probe" && action != "render-check" && action != "play" {
		return nil, badChoice
	}
	switch action {
	case "init":
		status := c.adapterStatus()
		visible := c.catalog
		if len(visible) == 0 {
			visible = games
		}
		return map[string]any{"language": c.chosen.Language, "games": visible, "preferred": c.preferred,
			"tools":   companions(),
			"records": playerRecords(), "adapters": status.Games, "module": status, "outputs": outputModes}, nil
	case "adapter-builder":
		if input.Game != "" {
			return nil, badChoice
		}
		return c.openBuilder(input.Language)
	case "adapter-status", "adapter-reset", "adapter-pick", "runtime-pick", "runtime-reset":
		if input.Game != "" {
			return nil, badChoice
		}
		picker := nativeAdapter
		if action == "runtime-pick" {
			picker = nativeRuntime
		}
		return c.adapterAction(action, input.Language, picker)
	case "exit":
		return struct{}{}, c.action("exit", "")
	case "stop-check":
		c.Lock()
		defer c.Unlock()
		if c.cancel != nil && !c.bench.active() && !c.capture.active() {
			c.cancel()
		}
		return struct{}{}, nil
	case "records":
		return playerRecords(), nil
	case "status":
		c.Lock()
		defer c.Unlock()
		return c.snapshotGames(), nil
	}
	if gameFolder(input.Game) == "" || !c.chosen.hasGame(input.Game) || input.Language != "en" && input.Language != "zh" {
		return nil, badChoice
	}
	switch action {
	case "probe", "render-check":
		return c.probeGame(input.Game, input.Device, action == "render-check")
	case "play":
		return c.playConfigured(input.Game, input.Language, input.Device)
	case "saves":
		path, err := prepareProfile(input.Game)
		if err != nil {
			return nil, err
		}
		return struct{}{}, openFolder(path)
	case "edit":
		file, err := c.application("editor")
		if err != nil {
			return nil, err
		}
		cmd := exec.Command(file, "--no-open")
		cmd.Dir = filepath.Dir(file)
		url, err := c.work.listen(cmd, "Editor")
		if err != nil {
			return nil, err
		}
		return map[string]string{"url": url + "?lang=" + input.Language + "&template=" + input.Game}, nil
	}
	return nil, badChoice
}
