package main

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

//go:embed ui
var ui embed.FS

type app struct {
	machine machine
	tools   toolchain
	quit    chan struct{}
	busy    sync.Mutex
	last    atomic.Int64
}

type request struct {
	options
	Language string `json:"language"`
}

/** Start the selected browser without a console window or inherited project identifier. */
func launch(app string, args ...string) bool {
	cmd := exec.Command(app, args...)
	cmd.Env = environment()
	quiet(cmd)
	if cmd.Start() != nil {
		return false
	}
	go cmd.Wait()
	return true
}

/** Accept only one interactive operation at a time, including the native picker. */
func (a *app) action(ctx context.Context, name string, q request) any {
	if !a.busy.TryLock() {
		return result{Code: "busy"}
	}
	defer a.busy.Unlock()
	switch name {
	case "init":
		return a.machine
	case "directory":
		return directory(ctx, q.Language)
	case "build":
		return a.tools.build(ctx, q.options)
	case "stop":
		select {
		case a.quit <- struct{}{}:
		default:
		}
		return result{Code: "stopped"}
	}
	return result{Code: "invalid"}
}

/** Bind each session to its own loopback host, UI path and same-origin JSON requests. */
func (a *app) handler(host, prefix string) http.Handler {
	assets, _ := fs.Sub(ui, "ui")
	static := http.StripPrefix(prefix, http.FileServer(http.FS(assets)))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'")
		if r.Host != host || !strings.HasPrefix(r.URL.Path, prefix) {
			http.NotFound(w, r)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, prefix)
		if r.Method == "GET" && !strings.HasPrefix(name, "api/") {
			static.ServeHTTP(w, r)
			return
		}
		if r.Method != "POST" || r.Header.Get("Origin") != "http://"+host ||
			r.Header.Get("Content-Type") != "application/json" || !strings.HasPrefix(name, "api/") {
			http.Error(w, "Unavailable", http.StatusForbidden)
			return
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10))
		dec.DisallowUnknownFields()
		var q request
		if dec.Decode(&q) != nil || dec.Decode(new(any)) != io.EOF {
			http.Error(w, "Invalid input", http.StatusBadRequest)
			return
		}
		a.last.Store(time.Now().Unix())
		state := a.action(r.Context(), strings.TrimPrefix(name, "api/"), q)
		a.last.Store(time.Now().Unix())
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(state)
	})
}

/** Serve a single local session, then leave after closing the UI or the idle timeout. */
func serve(m machine, t toolchain, headless bool, idle time.Duration) error {
	socket, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer socket.Close()
	host, prefix := socket.Addr().String(), "/"+rand.Text()+"/"
	a := app{machine: m, tools: t, quit: make(chan struct{}, 1)}
	a.last.Store(time.Now().Unix())
	server := &http.Server{Handler: a.handler(host, prefix), ReadHeaderTimeout: 4 * time.Second,
		ReadTimeout: 12 * time.Second, IdleTimeout: time.Minute, MaxHeaderBytes: 8192}
	done := make(chan error, 1)
	go func() { done <- server.Serve(socket) }()
	url := "http://" + host + prefix
	fmt.Fprintln(os.Stdout, url)
	if !headless && !browse(url) {
		fmt.Fprintln(os.Stderr, "Open the local address in your browser.")
	}
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case err := <-done:
			return err
		case <-a.quit:
		case <-ticker.C:
			if time.Since(time.Unix(a.last.Load(), 0)) < idle || !a.busy.TryLock() {
				continue
			}
			a.busy.Unlock()
		}
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		return server.Shutdown(ctx)
	}
}
