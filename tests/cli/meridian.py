"""Run the shipped courtyard and verify repeatable gameplay, light cues and audio."""
import json
import subprocess
import wave

from common import EXE, check, png, run


def meridian(root):
    assert "960x540 | 16 samples/pixel" in run("--scene", "meridian", "--plan")
    run("--scene", "meridian", "--quality", "live", "--width", 160, "--height", 90,
        "--inspect", root / "tree.json", "-o", root / "atrium.png")
    doc = json.loads((root / "tree.json").read_text())
    assert next(e for e in doc["entities"] if e["name"] == "Dawn")["properties"]["irradiance"] == "Courtyard.tgi"
    assert doc["triangles"] > 100000 and doc["lights"] == 3
    assert doc["materials"] <= 16 and len(doc["entities"]) >= 150
    assert {n["name"] for n in doc["entities"]} >= {"Stamp1", "Edge", "Glass"}
    base = [EXE, "play", "--game", "meridian", "--headless", "--backend", "cpu", "--quality", "live"]
    plan = subprocess.check_output([*base, "--plan"], text=True)
    assert "640x360 | 1 samples/pixel" in plan
    for name, flags in (("demo", ["--demo", "--record", "input.tnr", "--fps", "1"]),
                        ("replay", ["--replay", "input.tnr", "--fps", "2"])):
        result = subprocess.run([*base, *flags, "--save-dir", "scores", "--width", "192", "--height", "108",
                                 "--audio-out", name + ".wav", "-o", name + ".png"],
                                cwd=root, check=True, capture_output=True, text=True, timeout=90)
        assert "840 ticks | 3/3 seals | solved" in result.stdout, result.stdout
        saved = json.loads((root / "scores/meridian.json").read_bytes())
        assert saved == {"version": 1, "data": {"best": 3 * 173}}, saved
        png(root / (name + ".png"), 192, 108)
        with wave.open(str(root / (name + ".wav"))) as audio:
            assert audio.getnchannels() == 2 and audio.getnframes() == 14 * 48000
            assert any(audio.readframes(48000))
    for ext in ("png", "wav"):
        assert (root / ("demo." + ext)).read_bytes() == (root / ("replay." + ext)).read_bytes()


check({"meridian": meridian})
