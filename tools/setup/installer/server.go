package main

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"strings"
	"time"
)

//go:embed ui
var screens embed.FS

/** Only a locally launched window can access the install controls. No content is fetched remotely. */
func (c *controller) handler(host, key string) http.Handler {
	ui, _ := fs.Sub(screens, "ui")
	static := http.StripPrefix(key, http.FileServer(http.FS(ui)))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Host != host || !strings.HasPrefix(r.URL.Path, key) {
			http.NotFound(w, r)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, key)
		if r.Method == "GET" && !strings.HasPrefix(name, "api/") {
			if name != "" && (!fs.ValidPath(name) || strings.Contains(name, "/")) {
				http.NotFound(w, r)
				return
			}
			if name == "frame-review.html" {
				w.Header().Set("Content-Security-Policy", w.Header().Get("Content-Security-Policy")+"; img-src 'self' blob:")
			}
			static.ServeHTTP(w, r)
			return
		}
		if r.Method != "POST" || r.Header.Get("Origin") != "http://"+host ||
			r.Header.Get("Content-Type") != "application/json" || !strings.HasPrefix(name, "api/") {
			http.Error(w, "Unavailable", http.StatusForbidden)
			return
		}
		c.Lock()
		c.last = time.Now()
		c.Unlock()
		body := http.MaxBytesReader(w, r.Body, 16<<10)
		dec := json.NewDecoder(body)
		dec.DisallowUnknownFields()
		if c.library && name == "api/frame-file" {
			c.frameFile(w, dec)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		result, err := c.request(strings.TrimPrefix(name, "api/"), dec)
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			result = map[string]string{"error": problem(err)}
		}
		json.NewEncoder(w).Encode(result)
	})
}

/** Exactly one complete JSON object belongs to a request. */
func readRequest(dec *json.Decoder, input any) bool {
	return dec.Decode(input) == nil && dec.Decode(new(any)) == io.EOF
}

/** Decode and dispatch one installer request. */
func (c *controller) request(action string, dec *json.Decoder) (any, error) {
	if c.library {
		return c.libraryRequest(action, dec)
	}
	var input struct {
		options
		Game    string   `json:"game"`
		Confirm bool     `json:"confirm"`
		Hidden  bool     `json:"hidden"`
		Filter  string   `json:"filter"`
		Remove  []string `json:"remove"`
		Add     []string `json:"add"`
	}
	if !readRequest(dec, &input) {
		return nil, badChoice
	}
	if action == "summary" {
		return c.summary(), nil
	}
	if !c.readyFor(action) {
		return nil, inflight
	}
	switch action {
	case "init":
		c.Lock()
		defer c.Unlock()
		return map[string]any{"machine": c.machine, "options": c.chosen, "status": c.state, "games": games}, nil
	case "detect":
		return c.refreshMachine()
	case "quote":
		c.Lock()
		m := c.machine
		c.Unlock()
		return c.bundle.preview(input.options, m), nil
	case "projects":
		return c.projects(input.Language)
	case "uninstall":
		if !input.Confirm || len(input.Remove) > 0 || len(input.Add) > 0 {
			return nil, badChoice
		}
		return c.reviewed(input.options, false, false, nil, true)
	case "remove":
		if len(input.Remove) == 0 || len(input.Add) != 0 {
			return nil, badChoice
		}
		return c.maintain(input.options, false, true, input.Remove)
	case "add":
		if len(input.Add) == 0 || len(input.Remove) != 0 {
			return nil, badChoice
		}
		return c.maintenance(input.options, false, input.Add...)
	case "upgrade-check", "upgrade":
		return c.transition(input.options, action == "upgrade")
	case "repair":
		return c.maintenance(input.options, true)
	case "verify":
		return c.check(input.options)
	case "list":
		return picker(input.Path, input.Hidden, input.Filter)
	case "install":
		return c.begin(input.options)
	case "status":
		return c.status(), nil
	case "library":
		return struct{}{}, c.showGames(input.Game, input.Language)
	case "cancel", "folder", "editor", "exit":
		return struct{}{}, c.action(action, input.Language)
	}
	if gameFolder(action) != "" {
		return struct{}{}, c.action(action, input.Language)
	}
	return nil, badChoice
}

/** Serve the installer on loopback and optionally open a browser. */
func (c *controller) serve(open bool) error {
	socket, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer socket.Close()
	host, key := socket.Addr().String(), "/"+rand.Text()+"/"
	url := "http://" + host + key
	if c.library {
		url += "arcade.html"
	}
	server := http.Server{Handler: c.handler(host, key), ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 12 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 8192}
	stop := make(chan error, 1)
	go func() { stop <- server.Serve(socket) }()
	fmt.Fprintln(os.Stdout, url)
	if open {
		if err := browse(url); err != nil {
			fmt.Fprintln(os.Stderr, err)
		}
	}
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	for {
		select {
		case err := <-stop:
			if errors.Is(err, http.ErrServerClosed) {
				return nil
			}
			return err
		case <-tick.C:
			c.Lock()
			idle := c.cancel == nil && !c.module.picking && time.Since(c.last) > 10*time.Minute
			c.Unlock()
			if !idle {
				continue
			}
		case <-c.quit:
		}
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		return server.Shutdown(ctx)
	}
}
