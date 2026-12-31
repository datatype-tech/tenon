"""A three-region path with one shared model, a corrupt level and budget pressure."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def project(folder):
    folder.mkdir(exist_ok=True)
    assets = folder / "assets"
    assets.mkdir(exist_ok=True)
    (folder / "tenon.stream").write_text("world assets/River.tnw\n")
    (folder / "tenon.assets").write_text("# Self-contained project\n")
    for source, name in (("meridian/assets/fern_02/opacity.png", "west.png"),
                         ("meridian/assets/marble_bust_01/textures/marble_bust_01_nor_gl_1k.jpg", "town.jpg"),
                         ("meridian/assets/rusty_metal_02/arm.jpg", "east.jpg"),
                         ("library/props/Crate_L2.glb", "crate.glb")):
        shutil.copyfile(ROOT / "samples" / source, assets / name)
    regions = []
    for i, (title, image) in enumerate(zip(("West", "Town", "East"), ("west.png", "town.jpg", "east.jpg"))):
        files = [image] + (["crate.glb"] if i else [])
        crate = 'entity Crate { type=model; src="crate.glb"; pos=1,0,0; }' if i else ""
        level = title + ".tnm"
        (assets / level).write_text(f"""level {title} {{
    entity Eye {{ type=camera; pos=0,1,4; target=0,0,0; fov=41; }}
    entity {title}Floor {{ type=box; size=2,1,1; albedo_map="{image}"; }}
    entity Sun {{ type=sun; direction=1,-1,-1; intensity=2; }}
    {crate}
}}
""")
        regions.append({"name": title, "level": level, "x": i*10, "radius": 6, "files": files})
    (assets / "Broken.tnm").write_text("level Broken { entity Cube {")
    regions.append({"name": "Broken", "level": "Broken.tnm", "x": 30, "radius": 4, "files": []})
    data = {"version": 1, "budget_kib": 256, "models_kib": 256, "blocks": 1, "lookahead": 2, "regions": regions}
    file = assets / "River.tnw"
    file.write_text(json.dumps(data))
    return file, data


def main():
    with tempfile.TemporaryDirectory(prefix="tenon-regions-") as temp:
        folder = Path(temp)
        file, data = project(folder)
        invalid = []
        for i, params in enumerate([{"budget_kib": 128}, {"blocks": 0}, {"regions": []},
                                    {"models_kib": -1}, {"models_kib": 3.5}, {"models_kib": 262145}, {"models_kib": True},
                                    {"prepare": -1}, {"prepare": 1.5}, {"prepare": 1025},
                                    {"prepare": False}, {"prepare": 0, "prepare_ms": 1.0},
                                    {"prepare": 1, "prepare_ms": 1001},
                                    {"regions": [dict(data["regions"][0], files=["../untrusted.jpg"])]}]):
            other = file.parent / f"Invalid{i}.tnw"
            other.write_text(json.dumps(dict(data, **params)))
            invalid.append(other)
        carry = [None, {}, [1], [{"name": "Game"}], [{"name": "3"}], [{"name": "Door", "pose": "x"}],
                 [{"name": "Door", "extra": 1}], [{"name": "Door", "enabled": 1}],
                 [{"name": "Door", "pose": "none", "enabled": False}], [{"name": "Door"}]*2,
                 [{"name": "Door", "motion": 1}], [{"name": "Door", "motion": True}],
                 [{"name": "Door", "motion": True, "pose": "none"}],
                 [{"name": "A"*195}], [{"name": f"Node{i}"} for i in range(513)]]
        sys.path.insert(0, str(ROOT / "editor"))
        from library.worlds import parse
        for i, rows in enumerate(carry):
            other = file.parent / f"Carry{i}.tnw"
            other.write_text(json.dumps(dict(data, carry=rows)))
            try:
                parse(other)
            except ValueError:
                pass
            else:
                raise AssertionError(f"Editor accepted malformed carry list {i}")
            invalid.append(other)
        subprocess.run([sys.argv[1], "run", "-O2", "--root", ROOT, "--link", sys.argv[2],
                        ROOT / "tests/bid/regions.bid", "--", file, *invalid], check=True, timeout=120)


        wrong = file.parent / "Wrong.tnm"
        wrong.write_text("""level Wrong {
            entity Floor { type=box; albedo_map="west.png"; }
            entity Missing { type=sphere; material=Unknown; }
        }""")
        data["regions"].append(dict(data["regions"][0], name="Wrong", level=wrong.name))
        staged, timed = file.parent / "Staged.tnw", file.parent / "Timed.tnw"
        staged.write_text(json.dumps(dict(data, budget_kib=192, prepare=1)))
        timed.write_text(json.dumps(dict(data, prepare=2, prepare_ms=0.00001)))
        subprocess.run([sys.argv[1], "run", "-O2", "--root", ROOT, "--link", sys.argv[2],
                        ROOT / "tests/bid/stage.bid", "--", staged, timed], check=True, timeout=120)


if __name__ == "__main__":
    main()
