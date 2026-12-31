"""Exercise authored dialog and the same routing graph on both native game clients."""
import json
import shutil


def configure_intro(samples, assets, template):
    """Apply a spatial voice and all processor types to the relocated timeline.

    @param samples Original engine fixtures.
    @param assets Destination project's own assets directory.
    @param template Either the animated character or off-screen narrator example.
    """
    script = assets / "Intro.json"
    if template == "crossing":
        doc = json.loads((samples / "timelines/Watch.json").read_text())
        doc["duration"] = 10
        doc["clips"][-1][1] += 4
    else:
        doc = json.loads(script.read_text())
    shutil.copy(samples / "game/audio/steam.wav", assets / "对白.wav")
    doc["speech"] = [[0.125, "对白.wav", int(template == "crossing"), 0.8]]
    doc["music"] = [[0, "对白.wav", min(doc["duration"], 2), 0, .25, 0, .1, True]]
    doc["inserts"] = [
        ["music", [["duck", 0, "dialogue", -32, 4, 2, 90]]],
        ["dialogue", [["highpass", 0, 120, .707]]],
    ]
    doc["processors"] = [
        ["highpass", 0, 180, .73], ["lowpass", 1, 8600, 1.2], ["peak", 2, 2400, .95, 4],
        ["delay", 3, 93, .42, .4], ["gain", 4, 2], ["compressor", 5, -12, 2, 2, 140],
        ["pan", 6, .24], ["width", 7, 1.6], ["drive", 8, 1], ["blend", 0, 9, .72],
        ["ceiling", 10, -8],
    ]
    script.write_text(json.dumps(doc))
