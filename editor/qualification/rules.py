"""Shared checks for JSON records and associated image evidence."""
from datetime import datetime
import json
import re

from frame_contract import validate_archive
from profiles import (ADAPTIVE, DYNAMIC, LIVE, LOW_LATENCY, NGX, RR, adaptive_counts,
                      check_dimensions, check_hud, check_profile, check_timings, evaluations, fixed_factor)

FORMAT = "tenon.hardware/1"
CHECKS = ("devices", "cpu", "rtx", *NGX, *LIVE, "linux", "linux-gpu", "windows", "windows-gpu",
          "emulated", "emulated-gpu", "webgpu", "android", "touch", "playstation", "audio")


def validate(record):
    if not isinstance(record, dict) or record.get("schema") != FORMAT:
        raise ValueError("Expected a Tenon hardware record")
    if record.get("clientProfile", "quick") not in ("quick", "full-hd"):
        raise ValueError("Unexpected player capture profile")
    for key in ("system", "time", "build"):
        if not isinstance(record.get(key), str) or not 1 <= len(record[key]) <= 160:
            raise ValueError("Missing or invalid " + key)
    datetime.fromisoformat(record["time"].replace("Z", "+00:00"))
    rows = record.get("tests")
    if not isinstance(rows, list) or not 0 < len(rows) <= len(CHECKS):
        raise ValueError("Missing or invalid test list")
    seen = set()
    for row in rows:
        if not isinstance(row, dict) or row.get("id") not in CHECKS or row["id"] in seen:
            raise ValueError("Duplicate or unknown check")
        seen.add(row["id"])
        if (row.get("status") not in ("pass", "fail", "blocked") or
                not isinstance(row.get("detail"), str) or not isinstance(row.get("metrics"), dict)):
            raise ValueError("Invalid check data")
        if "frameEvidence" in row["metrics"]:
            if row["status"] != "pass":
                raise ValueError("Unexpected archive for an unsuccessful probe")
            validate_archive(row["id"], row["metrics"]["frameEvidence"])
        if row["status"] == "pass":
            check_pass(row["id"], row["metrics"], row["detail"])
    passed = {t["id"] for t in rows if t["status"] == "pass"}
    if passed.intersection(NGX) and "rtx" not in passed:
        raise ValueError("NGX probes require matching NVIDIA hardware")
    for key, required in (("linux-gpu", "linux"), ("windows-gpu", "windows")):
        if key in passed and required not in passed:
            raise ValueError(key + " requires a matching " + required + " test")
    for row in rows:
        if row["id"] in LIVE and row["status"] == "pass":
            check_live(row["metrics"], passed, record.get("sha256"))
    return record


def check_live(metrics, passed, hashes):
    """Tie a Live result to the native player checks and measured binaries in this run."""
    platform = metrics.get("platform")
    if platform not in ("linux", "windows") or platform + "-gpu" not in passed:
        raise ValueError("Live requires a native desktop replay on hardware")
    adapter = metrics.get("adapter")
    if (not isinstance(adapter, str) or "NVIDIA" not in adapter or "RTX" not in adapter
            or metrics.get("vendor") != 4318 or type(metrics.get("deviceType")) is not int
            or metrics["deviceType"] not in (1, 2)):
        raise ValueError("Live requires an NVIDIA RTX adapter")
    for key in ("client", "liveModule", "trace"):
        value = metrics.get(key + "Sha256")
        if not isinstance(value, str) or not re.fullmatch("[a-f0-9]{64}", value):
            raise ValueError("Missing Live digest for " + key)
        if key != "trace" and (not isinstance(hashes, dict) or hashes.get(key) != value):
            raise ValueError("Live binary mismatch for " + key)


def check_pass(key, metrics, detail):
    def digest(field):
        value = metrics.get(field)
        return isinstance(value, str) and re.fullmatch(r"[a-f0-9]{64}", value)
    if key in ("rtx", "cpu"):
        marks = (("Vulkan RT | NVIDIA (vendor 4318,", "physical GPU") if key == "rtx" else
                 ("CPU | CPU (vendor 0,", "software"))
        if not all(x in detail for x in (*marks, "3 frames 96x56", "Tenon verify PASS")):
            raise ValueError("Missing three-frame reference comparison")
    if key in ("windows", "linux", "emulated"):
        audio = metrics.get("offlineAudioFrames")
        if (not digest("image") or not digest("recording") or metrics.get("frames") != 4 or
                type(audio) is not int or audio not in (0, 19200)):
            raise ValueError("Incomplete client replay")
    if key in ("windows-gpu", "linux-gpu", "emulated-gpu"):
        kind = metrics.get("deviceType")
        if (key == "emulated-gpu" or type(kind) is not int or kind not in (1, 2)
                or metrics.get("computeVerified") is not True or metrics.get("frames") != 4
                or not digest("sha256")):
            raise ValueError("Expected four frames on a hardware adapter")
    if key in NGX or key in LIVE:
        check_profile(LIVE.get(key, key), metrics, key in LIVE)
    if key in ("android", "touch", "playstation", "audio", "webgpu"):
        if metrics.get("confirmed") is not True or metrics.get("automated") is not False:
            raise ValueError("Device confirmation is missing")
        if metrics.get("ready") is not True:
            raise ValueError("Device check is not ready")
        if key in ("android", "webgpu"):
            frames = metrics.get("completed")
            if (metrics.get("adapter") != "device" or metrics.get("renderer") != "webgpu" or
                    not isinstance(frames, int) or frames < 8):
                raise ValueError("WebGPU hardware required")
        if key in ("android", "touch"):
            distance = metrics.get("distance")
            if not isinstance(distance, int) or distance < 24:
                raise ValueError("No touchscreen drag")
        fields = {"playstation": ("paired", "axis", "button", "returned", "padUsed"),
                  "audio": ("output", "channels"), "android": ("switched",)}
        if any(metrics.get(f) is not True for f in fields.get(key, ())):
            raise ValueError("Incomplete device evidence")


def read(path):
    if not path.is_file() or path.stat().st_size > 131072:
        raise ValueError("A hardware record must fit in 128 KiB")
    return validate(json.loads(path.read_text(encoding="utf-8-sig")))
