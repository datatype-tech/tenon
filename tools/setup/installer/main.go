package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"strings"
)

/** Launch the graphical installer or run an explicitly requested noninteractive installation. */
func run() error {
	if digest == "arcade" {
		return arcade()
	}
	noBrowser := flag.Bool("no-browser", false, "print the local setup URL without launching a window")
	install := flag.String("install", "", "install directly into this absolute empty or new directory")
	upgrade := flag.String("upgrade", "", "upgrade a recognized installation and keep prior versions in recovery")
	checkUpgrade := flag.String("check-upgrade", "", "inspect a recognized installation and report proposed changes without writing")
	add := flag.String("add", "", "extend an existing installation using --components")
	remove := flag.String("remove", "", "move installed optional --components into a recovery folder")
	uninstall := flag.String("uninstall", "", "remove all verified package files and keep user projects")
	groups := flag.String("components", "", "optional components (games,engine,bid or game:ID)")
	repair := flag.String("repair", "", "restore missing and changed files from this package, backing up originals")
	verify := flag.String("verify", "", "verify an installed directory using this package, without writing files")
	report := flag.Bool("inspect", false, "print the detected SDK and package sizes without installing")
	sdk := flag.String("bid", "auto", "Bid SDK selection for --install (auto, install, skip)")
	games := flag.Bool("games", true, "include sample games")
	titles := flag.String("titles", "", "include selected game IDs, e.g. meridian,lantern (default all)")
	engine := flag.String("engine", "auto", "command-line tools for --install (auto, install, skip)")
	addShortcut := flag.Bool("shortcut", false, "create a per-user applications menu entry")
	language := flag.String("lang", "", "initial language (zh or en)")
	flag.Parse()
	if flag.NArg() != 0 {
		return errors.New("unexpected command argument")
	}
	if *titles != "" && (*install == "" || !*games || *report || *verify != "" || *repair != "") {
		return badChoice
	}
	a, err := bundle()
	if err != nil {
		return fmt.Errorf("installation data unavailable: %w", err)
	}
	defer a.zip.Close()
	if *uninstall != "" {
		if flag.NFlag() != 1 {
			return badChoice
		}
		q, err := a.installed(*uninstall)
		if err != nil {
			return err
		}
		ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
		defer cancel()
		result, err := a.uninstall(ctx, q, func(progress) {})
		if err != nil {
			result.Phase, result.Error = "error", problem(err)
		}
		if failed := json.NewEncoder(os.Stdout).Encode(result); failed != nil {
			return failed
		}
		return err
	}
	if *checkUpgrade != "" || *upgrade != "" {
		if flag.NFlag() != 1 {
			return badChoice
		}
		if *checkUpgrade != "" {
			return a.updateCommand(*checkUpgrade, false)
		}
		return a.updateCommand(*upgrade, true)
	}
	if *add != "" || *remove != "" || *groups != "" {
		if (*add == "") == (*remove == "") || *groups == "" || flag.NFlag() != 2 {
			return badChoice
		}
		path := *add
		if *remove != "" {
			path = *remove
		}
		q, err := a.installed(path)
		if err != nil {
			return err
		}
		ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
		defer cancel()
		var result progress
		requested := strings.Split(*groups, ",")
		if *remove != "" {
			result, err = a.removeGroups(ctx, q, requested, func(progress) {})
		} else {
			result, err = a.extend(ctx, q, requested, detect(a), func(progress) {})
		}
		if err != nil {
			result.Phase, result.Error = "error", problem(err)
		}
		if writeErr := json.NewEncoder(os.Stdout).Encode(result); writeErr != nil {
			return writeErr
		}
		return err
	}
	if *verify != "" || *repair != "" {
		if *install != "" || *report || *verify != "" && *repair != "" {
			return badChoice
		}
		path := *verify
		if *repair != "" {
			path = *repair
		}
		q, err := a.installed(path)
		if err != nil {
			return err
		}
		ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
		defer cancel()
		var result progress
		if *repair != "" {
			result, err = a.repair(ctx, q, nil, func(progress) {})
		} else {
			result, err = a.verify(ctx, q, func(progress) {})
		}
		if err != nil {
			result.Phase, result.Error = "error", problem(err)
		}
		if writeErr := json.NewEncoder(os.Stdout).Encode(result); writeErr != nil {
			return writeErr
		}
		return err
	}
	if *language != "" && *language != "zh" && *language != "en" {
		return badChoice
	}
	if !*report && *install == "" {
		ui := graphical(a, *language)
		defer ui.startup.stop()
		return ui.serve(!*noBrowser)
	}
	machine := detect(a)
	if *language != "" {
		machine.Locale = *language
	}
	if *report {
		return json.NewEncoder(os.Stdout).Encode(machine)
	}
	opts := machine.defaults()
	opts.Path = *install
	opts.Games = *games
	opts.Titles = *titles
	opts.Shortcut = *addShortcut
	opts.Bid = *sdk
	switch *engine {
	case "skip":
		opts.Engine = false
	case "install":
		opts.Engine = true
	case "auto":
	default:
		return badChoice
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	var last string
	return a.install(ctx, machine, opts, func(p progress) {
		label := p.Phase + " " + p.Group
		if label != last {
			fmt.Fprintln(os.Stdout, label)
			last = label
		}
		if p.ShortcutFailed {
			fmt.Fprintln(os.Stderr, "Menu shortcut unavailable")
		}
	})
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "Tenon setup:", err)
		os.Exit(1)
	}
}
