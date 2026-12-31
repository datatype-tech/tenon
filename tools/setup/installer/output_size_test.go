package main

import (
	"fmt"
	"strings"
	"testing"
)

/** The menu, probe, comparison and launch must agree on both axes. */
func TestOutputModes(t *testing.T) {
	seen := make(map[outputSize]bool)
	for _, size := range outputModes {
		if seen[size] || !size.allowed(true) || size.Width > 3840 || size.Height > 2160 {
			t.Fatal("invalid output mode", size)
		}
		seen[size] = true
		b := benchRequest{Width: size.Width, Height: size.Height}
		p := libraryPreset()
		p.Width, p.Height = size.Width, size.Height
		for _, plan := range []*devicePlan{nil, &p} {
			args, err := b.arguments(plan)
			if plan != nil && size.Height == 270 {
				if err == nil {
					t.Fatal("diagnostic size accepted for reconstruction")
				}
				continue
			}
			expected := fmt.Sprintf(" --width %d --height %d ", size.Width, size.Height)
			if err != nil || !strings.Contains(strings.Join(args, " "), expected) {
				t.Fatal("failed to apply output size", expected, args, err)
			}
		}
	}
	for _, size := range []outputSize{{0, 0}, {-1, 720}, {0, 600}, {9999, 1080}, {3440, 2160}, {1680, 721}} {
		p := libraryPreset()
		p.Width, p.Height = size.Width, size.Height
		b := benchRequest{Width: size.Width, Height: size.Height}
		if _, err := p.arguments(); err == nil {
			t.Fatal("unsupported dimensions in a device plan", size)
		}
		if _, err := b.arguments(nil); err == nil {
			t.Fatal("unsupported dimensions in a baseline", size)
		}
	}
}

/** Compare three displays with the same height. Width inferred from height would mix their results. */
func TestWideComparison(t *testing.T) {
	for _, width := range []int{1920, 2560, 3840} {
		size := outputSize{width, 1080}
		p := samplePlan()
		p.Width, p.Height = width, 1080
		b := benchRequest{Height: 1080}
		if _, err := b.arguments(p); (err == nil) != (width == 1920) {
			t.Fatal("old 1080p callers must retain their original aspect ratio")
		}
		for _, plan := range []*devicePlan{nil, p} {
			doc := sampleTrace(plan != nil)
			rays := width
			if plan != nil {
				rays = width * 7 / 8
			}
			for i := range doc.TraceEvents {
				f := &doc.TraceEvents[i].Args
				f.Width, f.FilmWidth, f.Rays = width, width, rays
				f.Height, f.FilmHeight, f.Rows = 1080, 1080, 1080*rays/width
			}
			m, err := doc.measure(size, plan)
			if err != nil || m.MinWidth != rays || m.MaxWidth != rays {
				t.Fatal("incorrect input range", width, m, err)
			}
			doc.TraceEvents[0].Args.FilmWidth--
			if _, err := doc.measure(size, plan); err == nil {
				t.Fatal("accepted a different width during warm-up")
			}
		}
	}
}

/** DLAA has to render at the requested output size even when the mode string matches. */
func TestNativeDLAA(t *testing.T) {
	p := samplePlan()
	p.Mode = "dlaa"
	f := sampleTrace(true).TraceEvents[0].Args
	f.DLSS, f.AA = p.Mode, "dlaa+rr"
	if f.matches(0, p.output(), p) {
		t.Fatal("accepted reduced-resolution DLAA")
	}
	f.Rays, f.Rows = f.Width, f.Height
	if !f.matches(0, p.output(), p) {
		t.Fatal("rejected native DLAA")
	}
}
