package main

import "slices"

/** Only these pixel pairs are accepted from the library. The smallest is for native diagnostics. */
type outputSize struct {
	Width  int `json:"width"`
	Height int `json:"height"`
}

var outputModes = []outputSize{
	{480, 270}, {960, 540}, {1280, 720}, {1600, 900}, {1920, 1080}, {2560, 1440}, {3840, 2160},
	{960, 600}, {1280, 800}, {1440, 900}, {1920, 1200}, {2560, 1600},
	{1680, 720}, {2560, 1080}, {3440, 1440}, {3840, 1600}, {3840, 1080},
}

/** Older callers send only height, which denotes a 16:9 mode. Never infer a wider aspect. */
func requestedSize(width, height int) outputSize {
	if width == 0 && height >= 270 && height <= 2160 && height%9 == 0 {
		width = height * 16 / 9
	}
	return outputSize{width, height}
}

func (s outputSize) allowed(native bool) bool {
	return (native || s.Height >= 540) && slices.Contains(outputModes, s)
}

func (p devicePlan) output() outputSize { return requestedSize(p.Width, p.Height) }

func (b benchRequest) output() outputSize { return requestedSize(b.Width, b.Height) }
