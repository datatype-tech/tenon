package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"hash/crc32"
	"image/png"
	"io"
	"os"
	"regexp"
)

const frameLimit = 64 << 20

var captureInput = regexp.MustCompile(`^[1-9][0-9]{0,3}x[1-9][0-9]{0,3}$`)

type captureItem struct {
	File, Source string
	Input        *string
	Index        int
	Slot, Slots  int
}

type captureManifest struct {
	Grid                                                *gameGrid
	DemoStep, SamplingHz                                int
	Version, Width, Height, Rendered, Generated, Stride int
	Backend, Images                                     string
	Orbit                                               *bool
	Items                                               []captureItem
}

/** Only the generated slots immediately preceding a selected render belong to that render. */
func (m captureManifest) ordered(interpolation bool) bool {
	if m.Stride < 1 || m.Stride >= captureFrames || m.Generated < 0 || m.Generated > (captureFrames-1)*5 {
		return false
	}
	cursor, inserts, frames := 0, 0, 0
	for i := 0; i < captureFrames; i++ {
		if i%m.Stride != 0 && i != captureFrames-1 {
			continue
		}
		if cursor >= len(m.Items) {
			return false
		}
		stem := fmt.Sprintf("frame_%06d", i)
		slots := m.Items[cursor].Slots
		if slots < 0 || slots > 5 || slots > 0 && (!interpolation || i == 0) || cursor+slots >= len(m.Items) {
			return false
		}
		for s := 1; s <= slots; s++ {
			g := m.Items[cursor]
			if g.Index != i || g.Source != "generated" || g.Slot != s || g.Slots != slots || g.Input != nil ||
				g.File != fmt.Sprintf("%s.g%d.png", stem, s) {
				return false
			}
			cursor++
		}
		row := m.Items[cursor]
		if row.Index != i || row.Source != "rendered" || row.Slot != 0 || row.Slots != 0 ||
			row.File != stem+".png" || row.Input == nil || !captureInput.MatchString(*row.Input) {
			return false
		}
		cursor++
		frames++
		inserts += slots
	}
	factor := 1
	if interpolation {
		factor = 2
	}
	return cursor == len(m.Items) && cursor <= factor*16 && frames*m.Width*m.Height <= 8<<20 &&
		cursor*m.Width*m.Height <= factor*(8<<20) && inserts <= m.Generated &&
		m.Generated-inserts <= (captureFrames-frames)*5 && (interpolation || m.Generated == 0)
}

/** Check the stored bytes in place. Each record must occupy a separate span in the archive. */
func (r captureRequest) inspectArchive(data []byte, p *devicePlan) *capturePass {
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil || len(archive.File) < 3 || len(archive.File) > 33 {
		return nil
	}
	var doc captureManifest
	var end int64
	for i, f := range archive.File {
		if f.Method != zip.Store || f.CompressedSize64 != f.UncompressedSize64 || f.UncompressedSize64 == 0 ||
			f.UncompressedSize64 > frameLimit || f.Flags & ^uint16(2048) != 0 {
			return nil
		}
		offset, err := f.DataOffset()
		if err != nil || offset < end || offset > int64(len(data))-int64(f.UncompressedSize64) {
			return nil
		}
		end = offset + int64(f.UncompressedSize64)
		entry := data[offset:end]
		if crc32.ChecksumIEEE(entry) != f.CRC32 {
			return nil
		}
		if i == len(archive.File)-1 {
			if f.Name != "review.json" || len(entry) > 32768 || json.Unmarshal(entry, &doc) != nil {
				return nil
			}
			break
		}
		config, err := png.DecodeConfig(bytes.NewReader(entry))
		if err != nil || config.Width != r.output().Width || config.Height != r.Height {
			return nil
		}
	}
	if doc.Width != r.output().Width || doc.Height != r.Height || doc.Orbit == nil ||
		*doc.Orbit || len(doc.Items) != len(archive.File)-1 {
		return nil
	}
	for i, item := range doc.Items {
		if archive.File[i].Name != item.File {
			return nil
		}
	}
	take := &capturePass{data: data, Bytes: len(data), Images: len(doc.Items), Generated: doc.Generated}
	if r.grid != nil {
		if p != nil || !r.grid.matches(doc) {
			return nil
		}
		return take
	}
	if doc.Version != 1 || doc.Grid != nil || doc.Rendered != captureFrames {
		return nil
	}
	if (doc.DemoStep != 0 || r.Reference || doc.SamplingHz != 0) &&
		(doc.DemoStep != r.step() || doc.SamplingHz != 60/r.step()) {
		return nil
	}
	backend, kind := "compute", "rendered"
	if r.Software {
		backend = "cpu"
	} else if p != nil {
		backend = "dlss"
		if p.Frames != "off" {
			kind = "rendered-and-generated"
		}
	}
	if doc.Backend != backend || doc.Images != kind || !doc.ordered(kind != "rendered") {
		return nil
	}
	if r.Reference && p != nil {
		take.plan = r.replay(data, doc)
	}
	return take
}

/** Read one bounded regular file before the private working folder is discarded. */
func (r captureRequest) loadArchive(file string, p *devicePlan) *capturePass {
	info, err := os.Lstat(file)
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > frameLimit {
		return nil
	}
	handle, err := os.Open(file)
	if err != nil {
		return nil
	}
	defer handle.Close()
	data := make([]byte, info.Size())
	if _, err = io.ReadFull(handle, data); err != nil {
		return nil
	}
	return r.inspectArchive(data, p)
}
