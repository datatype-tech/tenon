package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"hash/crc32"
	"image"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

/** Match the PNG dimensions and stored entry layout of the player without running a GPU. */
func frameFixture(t *testing.T, width int, mutate func(*captureManifest)) []byte {
	t.Helper()
	var picture, data bytes.Buffer
	if err := png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, width, 270))); err != nil {
		t.Fatal(err)
	}
	w := zip.NewWriter(&data)
	put := func(name string, body []byte) {
		n := uint64(len(body))
		entry, err := w.CreateRaw(&zip.FileHeader{Name: name, CRC32: crc32.ChecksumIEEE(body),
			CompressedSize64: n, UncompressedSize64: n, Method: zip.Store})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := entry.Write(body); err != nil {
			t.Fatal(err)
		}
	}
	format, orbit := "480x270", false
	m := captureManifest{Version: 1, Width: 480, Height: 270, Rendered: 16, Stride: 15, Images: "rendered",
		Backend: "cpu", Orbit: &orbit, Items: []captureItem{
			{File: "frame_000000.png", Source: "rendered", Input: &format},
			{File: "frame_000015.png", Source: "rendered", Index: 15, Input: &format},
		}}
	for _, row := range m.Items {
		put(row.File, picture.Bytes())
	}
	if mutate != nil {
		mutate(&m)
	}
	doc, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	put("review.json", doc)
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return data.Bytes()
}

func TestCaptureArchive(t *testing.T) {
	r := captureRequest{Software: true, benchRequest: benchRequest{Game: "lantern", Language: "zh", Height: 270}}
	file := filepath.Join(t.TempDir(), "review.zip")
	write := func(data []byte) *capturePass {
		if err := os.WriteFile(file, data, 0600); err != nil {
			t.Fatal(err)
		}
		return r.loadArchive(file, nil)
	}
	data := frameFixture(t, 480, nil)
	if take := write(data); take == nil || take.Images != 2 || !bytes.Equal(take.data, data) {
		t.Fatal("valid sampled timeline rejected")
	}
	data[bytes.Index(data, []byte("IDAT"))+4] ^= 1
	if write(data) != nil || write(data[:22]) != nil || write(frameFixture(t, 479, nil)) != nil {
		t.Fatal("bad image checksum, dimensions or truncated directory")
	}
	for i, change := range []func(*captureManifest){
		func(m *captureManifest) { m.Generated = 1 },
		func(m *captureManifest) { m.Orbit = nil },
		func(m *captureManifest) { m.Stride = 1 },
		func(m *captureManifest) { m.Items[0], m.Items[1] = m.Items[1], m.Items[0] },
		func(m *captureManifest) { m.Items[1].File = m.Items[0].File },
		func(m *captureManifest) { m.Items[1].Input = nil },
		func(m *captureManifest) { m.Items[0].Source = "generated" },
	} {
		if write(frameFixture(t, 480, change)) != nil {
			t.Fatal("accepted invalid metadata", i)
		}
	}
	if err := os.Truncate(file, frameLimit+1); err != nil || r.loadArchive(file, nil) != nil {
		t.Fatal("oversized archive", err)
	}
}

func TestCaptureSlots(t *testing.T) {
	in := "480x270"
	m := captureManifest{Stride: 15, Generated: 2, Width: 960, Height: 540, Items: []captureItem{
		{File: "frame_000000.png", Source: "rendered", Input: &in},
		{File: "frame_000015.g1.png", Source: "generated", Index: 15, Slot: 1, Slots: 2},
		{File: "frame_000015.g2.png", Source: "generated", Index: 15, Slot: 2, Slots: 2},
		{File: "frame_000015.png", Source: "rendered", Index: 15, Input: &in},
	}}
	if !m.ordered(true) || m.ordered(false) {
		t.Fatal("valid generated pair")
	}
	m.Generated = 1
	if m.ordered(true) {
		t.Fatal("more insertions than submitted")
	}
	m.Generated, m.Items[2].Slot = 2, 1
	if m.ordered(true) {
		t.Fatal("repeated slot")
	}
}

/** The previous browser tab must not cancel or download the replacement recording. */
func TestCaptureIdentity(t *testing.T) {
	c := session(nil, machine{})
	c.library = true
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	c.cancel = cancel
	c.capture = captureReport{ID: 3, Phase: "device", Native: &capturePass{data: []byte("archive")}}
	dec := func(body string) *json.Decoder {
		d := json.NewDecoder(strings.NewReader(body))
		d.DisallowUnknownFields()
		return d
	}
	for input, status := range map[string]int{
		`{"id":3,"pass":"native"}`:   200,
		`{"id":2,"pass":"native"}`:   404,
		`{"id":3,"pass":"device"}`:   404,
		`{"id":0,"pass":"native"}`:   400,
		`{"id":3,"pass":"unknown"}`:  400,
		`{"id":3,"pass":"native"}{}`: 400,
	} {
		w := httptest.NewRecorder()
		c.frameFile(w, dec(input))
		if w.Code != status || (status == 200) != (w.Body.String() == "archive") {
			t.Fatal(input, w.Code, w.Body)
		}
	}
	for _, choice := range []string{`{}`, `{"id":2}`, `{"id":3,"pass":"native"}`} {
		if _, err := c.frameAction("capture-stop", dec(choice)); err == nil || ctx.Err() != nil {
			t.Fatal("stale stop", choice)
		}
	}
	if _, err := c.frameAction("capture-stop", dec(`{"id":3}`)); err != nil || ctx.Err() == nil ||
		c.capture.Phase != "stopping" || c.capture.Native == nil {
		t.Fatal("native pass lost", err)
	}
}
