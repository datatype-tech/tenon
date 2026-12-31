package main

import (
	"regexp"
	"strconv"
	"strings"
)

/** Only selected, bounded diagnostic fields leave the local process. Missing
 * support flags and unknown sizes remain distinct from negative or zero values.
 */
type deviceResult struct {
	Window    *windowReport         `json:"window,omitempty"`
	Status    string                `json:"status"`
	Test      bool                  `json:"test,omitempty"`
	Reflex    string                `json:"reflex,omitempty"`
	Revision  int                   `json:"revision,omitempty"`
	Adapter   string                `json:"adapter,omitempty"`
	Vendor    string                `json:"vendor,omitempty"`
	Driver    string                `json:"driver,omitempty"`
	Input     string                `json:"input,omitempty"`
	Minimum   string                `json:"minimum,omitempty"`
	Maximum   string                `json:"maximum,omitempty"`
	Limit     string                `json:"limit,omitempty"`
	Features  map[string]capability `json:"features,omitempty"`
	Allocated string                `json:"allocated,omitempty"`
	Estimate  string                `json:"estimate,omitempty"`
	Reason    string                `json:"reason,omitempty"`
}

type capability struct {
	Available string `json:"available"`
	Update    bool   `json:"update"`
	Required  string `json:"required,omitempty"`
}

var (
	chosenAdapter = regexp.MustCompile(`^Tenon NGX: selected ([^\x00-\x1f]{1,256}) \(vendor=(0x[0-9a-fA-F]{4,8}), driver=(\d{1,10})\)$`)
	featureRecord = regexp.MustCompile(`^Tenon NGX: capability=(sr|rr|fg) available=(-1|[01]) update=(-1|[01]) minimum=(\d{1,10}\.\d{2,10}) `)
	memoryRecord  = regexp.MustCompile(`^Tenon NGX: vram=(?:sr|rr|fg) (allocated|estimated)=(\d{1,20}) query=0x00000000$`)
	sizeRecord    = regexp.MustCompile(`^Tenon NGX: optimal=(\d{1,5}x\d{1,5}) minimum=(\d{1,5}x\d{1,5}) maximum=(\d{1,5}x\d{1,5})$`)
	limitRecord   = regexp.MustCompile(`^Tenon \| Vulkan NGX generation=(-1|[2-6]) maximum=([2-6]) target=(\d{1,4})$`)
	limitFailure  = regexp.MustCompile(`^Tenon NGX: requested \dx, maximum supported (\d)x$`)
	createdRecord = regexp.MustCompile(`^Tenon \| Vulkan NGX (DLSS|DLAA)( \+ RR)? (\d{1,5}x\d{1,5}) -> (\d{1,5}x\d{1,5}) preset=([1-5]) model=([-A-Z]) target=(\d+)$`)
	failureRecord = regexp.MustCompile(`^Tenon NGX: [a-zA-Z ]{1,60} failed \((0x[0-9a-fA-F]{8})\)$`)
)

/** Reject a zero exit from an old binary that ignored some or all of the requested settings. */
func (p devicePlan) matches(fields []string) bool {
	width, height, _ := strings.Cut(fields[3], "x")
	w, _ := strconv.Atoi(width)
	h, _ := strconv.Atoi(height)
	if w < 1 || h < 1 || w > p.output().Width || h > p.Height || (p.Mode == "dlaa" && fields[3] != fields[4]) {
		return false
	}
	model := p.Model
	if model == "default" {
		model = "-"
	}
	mode := []string{"", "quality", "balanced", "performance", "ultra-performance", "dlaa"}[fields[5][0]-'0']
	return mode == p.Mode && (fields[1] == "DLAA") == (mode == "dlaa") &&
		(fields[2] != "") == p.Rays && fields[4] == strconv.Itoa(p.output().Width)+"x"+strconv.Itoa(p.Height) &&
		fields[6] == model && fields[7] == strconv.Itoa(p.Target)
}

func (p devicePlan) report(log string, code int) deviceResult {
	result := deviceResult{Status: "failed", Features: make(map[string]capability)}
	created, generated := false, p.Frames == "off"
	adapters, sessions, limits := 0, 0, 0
	for _, row := range strings.Split(log, "\n") {
		line := strings.TrimSpace(row)
		if strings.HasPrefix(line, "TEST ONLY |") {
			result.Test = true
		}
		if f := chosenAdapter.FindStringSubmatch(line); f != nil {
			adapters++
			result.Adapter, result.Vendor, result.Driver = f[1], f[2], f[3]
		}
		if f := featureRecord.FindStringSubmatch(line); f != nil {
			entry := capability{Available: f[2], Update: f[3] == "1"}
			if f[4] != "0.00" {
				entry.Required = f[4]
			}
			result.Features[f[1]] = entry
		}
		if f := memoryRecord.FindStringSubmatch(line); f != nil {
			if f[1] == "allocated" {
				result.Allocated = f[2]
			} else {
				result.Estimate = f[2]
			}
		}
		if f := limitRecord.FindStringSubmatch(line); f != nil {
			limits++
			result.Limit = f[2]
			auto := f[1] == "-1" && p.Frames == "auto"
			fixed := f[1] != "-1" && f[1] <= f[2] && f[1]+"x" == p.Frames
			generated = (auto || fixed) && f[3] == strconv.Itoa(p.Refresh)
		}
		if f := limitFailure.FindStringSubmatch(line); f != nil {
			result.Limit = f[1]
		}
		if f := sizeRecord.FindStringSubmatch(line); f != nil {
			result.Minimum, result.Maximum = f[2], f[3]
		}
		if f := createdRecord.FindStringSubmatch(line); f != nil {
			sessions++
			result.Input = f[3]
			created = p.matches(f)
		}
		if f := failureRecord.FindStringSubmatch(line); f != nil {
			result.Reason = f[1]
		}
	}
	switch code {
	case 0:
		if created && generated && adapters <= 1 && sessions == 1 && limits <= 1 {
			result.Status = "ready"
		}
	case 2:
		result.Status = "conflict"
	case 77:
		result.Status = "unsupported"
	}
	return result
}
