package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func startupCall(c *controller, action string) (any, error) {
	return c.request(action, json.NewDecoder(strings.NewReader("{}")))
}

/** Two browser windows share one probe. Neither can get an early installation plan. */
func TestStartupScan(t *testing.T) {
	kit, m, _ := testKit(t, nil)
	m.Available, m.Locale = false, "en"
	release := make(chan struct{})
	c := scanning(kit, m, func(ctx context.Context, _ *archive, seed machine) machine {
		select {
		case <-release:
		case <-ctx.Done():
		}
		seed.Available, seed.Compatible = true, true
		return seed
	})
	defer c.startup.stop()
	banner, err := startupCall(c, "summary")
	if err != nil || banner.(map[string]string)["locale"] != "en" {
		t.Fatal(banner, err)
	}
	responses := make(chan options, 2)
	for range 2 {
		go func() {
			data, err := startupCall(c, "init")
			if err != nil {
				t.Error(err)
				return
			}
			responses <- data.(map[string]any)["options"].(options)
		}()
	}
	select {
	case <-responses:
		t.Fatal("defaults arrived before the probe")
	case <-time.After(40 * time.Millisecond):
	}
	close(release)
	for range 2 {
		select {
		case chosen := <-responses:
			if !chosen.Engine || chosen.Language != "en" || chosen.Bid != "auto" ||
				chosen.selectGroups(c.machine)["bid"] {
				t.Fatal(chosen)
			}
		case <-time.After(2 * time.Second):
			t.Fatal("initialization blocked")
		}
	}
}

/** Closing the window cancels the active check without publishing partial compatibility data. */
func TestExitDuringStartup(t *testing.T) {
	kit, m, _ := testKit(t, nil)
	c := scanning(kit, m, func(ctx context.Context, _ *archive, seed machine) machine {
		<-ctx.Done()
		seed.Version = "unpublished"
		return seed
	})
	defer c.startup.stop()
	if _, err := startupCall(c, "exit"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-c.startup.done:
	case <-time.After(2 * time.Second):
		t.Fatal("probe was not cancelled")
	}
	if c.machine.Version != m.Version || !c.startup.aborted {
		t.Fatal("cancelled result was published")
	}
	for _, action := range []string{"init", "quote", "install", "detect"} {
		if _, err := startupCall(c, action); err != inflight {
			t.Fatal(action, err)
		}
	}
}
