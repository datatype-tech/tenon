"""Check grid ownership, cache reuse and the assembled scene with the real SDK."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def district(project):
    assets = project / "assets"
    path = assets / "Atrium.tnm"
    shutil.copyfile(ROOT / "samples/library/props/Crate_L2.glb", assets / "Box.glb")
    shutil.copyfile(ROOT / "samples/meridian/assets/fern_02/opacity.png", assets / "Leaves.png")
    source = ["""# 白沙港 · grids with shared surfaces
level Atrium {
    entity Eye { type=camera; pos=4,4,16; target=0,2,-6; fov=49; exposure=0.48; }
    entity Air { type=sky; zenith=0.23,0.4,0.65; horizon=0.9,0.89,0.8; }
    entity Sun { type=sun; direction=-0.67,-0.82,-0.43; intensity=3.9; color=1,0.8,0.66; }
    entity Salt { type=material; color=0.76,0.68,0.54; roughness=0.71; }
    entity Copper { type=material; color=0.7,0.25,0.1; metallic=0.75; roughness=0.32; }
    entity Jetty { type=box; pos=0,-0.16,0; size=75,0.31,48; color=0.105,0.17,0.178; }
    entity Cargo { type=model; pos=0,0.65,0; src="Box.glb"; }
    entity Marker { type=box; pos=0,0.05,4; size=2,0.1,2; albedo_map="Leaves.png"; }
    entity Flag { type=cylinder; pos=2,2,5; size=0.1,4,0.1; target=$Marker; }
"""]
    for i in range(15):
        height = (i*7) % 5 + 3
        span = 2 + i % 3
        source.append(f"""    entity Pier{i} {{ pos={(i%5-2)*12},0,{(i//5-1)*12}; rot=0,{i*17},0;
        entity Plinth{i} {{ type=bevel; size={span+1},0.8,{span+1}; pos=0,0.4,0; material=Salt; }}
        entity Stack{i} {{ type=cylinder; segments=32; size={span},{height},{span}; pos=0,{height/2+.8},0; material=Salt; }}
        entity Cap{i} {{ type=sphere; segments=24; size={span},1.5,{span}; pos=0,{height+.8},0; material=Copper; }}
        entity Ring{i} {{ type=ring; size={span+1},0.45,{span+1}; pos=0,{height+.8},0; material=Copper; }}
    }}
""")
    path.write_text("".join(source)+"}\n", encoding="utf-8")
    return path


def compare_layers(base, built):
    """Expanding chosen proxies must reproduce the exact visible set and all near meshes."""
    clusters = {c["name"]: c for c in built["grid"]["clusters"]}
    uses = dict.fromkeys(clusters, 0)
    saved = 0
    for original, region in zip(base["regions"], built["regions"], strict=True):
        assert original["name"] == region["name"]
        active = []
        for layer in region["layers"]:
            name = layer["name"]
            if name in clusters:
                assert layer["level"].endswith("_Proxy.tnm")
                uses[name] += 1
                active.extend((leaf, True) for leaf in clusters[name]["cells"])
            else:
                active.append((name, layer["level"].endswith("_Proxy.tnm")))
        expected = [(l["name"], l["level"].endswith("_Proxy.tnm")) for l in original["layers"]]
        assert sorted(active) == sorted(expected), (region["name"], active, expected)
        saved += len(expected)-len(region["layers"])
    assert saved == built["grid"]["totals"]["savedLayers"]
    assert all(count and count == clusters[key]["uses"] for key, count in uses.items())


def hierarchy(run, project, source, original):
    """Exercise clipped clusters, all visible cells, the maximum depth and a native render."""
    world = source.with_name("Towers.tnw")
    cmd = ["assets", project, "--partition", source, "-o", world, "--json", "--cell", "12", "--near", "2"]
    for bad in [("2", ".1", ".2"), ("64", ".1", ".3"), ("9", ".25", ".3"),
                ("9", ".1", ".03"), ("nan", ".1", ".3"), ("9", "nan", ".3"), ("9", ".1", "inf")]:
        run(*cmd, "--far", "64", "--dry-run", "--tier", *bad, ok=False)
    layers = ["--tier", "9", ".1", ".26", "--tier", "26", ".04", ".8"]
    run(*cmd, "--far", "64", *layers, "--tier", "45", ".02", "1", "--tier", "50", ".01", "2", ok=False)
    clipped = json.loads(run(*cmd, "--far", "17", "--tier", "4", ".12", ".26", "--dry-run"))["world"]
    compare_layers(original, clipped)
    cmd.extend(["--far", "64"])
    single = json.loads(run(*cmd, "--dry-run"))["world"]
    deep = json.loads(run(*cmd, "--dry-run", *layers, "--tier", "27", ".02", "1"))["world"]
    compare_layers(single, deep)
    assert any(c["tier"] == 4 for c in deep["grid"]["clusters"]) and not world.exists()
    built = json.loads(run(*cmd, *layers))["world"]
    compare_layers(single, built)
    assert built["grid"]["totals"]["savedLayers"] == 52
    for c in built["grid"]["clusters"]:
        proxy = c["proxy"]
        blob = source.with_name("Towers_"+c["name"]+".glb").read_bytes()
        assert blob[:4] == b"glTF" and len(blob) == proxy["bytes"]
        assert 0 < proxy["triangles"] < c["original"] and proxy["error"] <= (.26 if c["tier"] == 2 else .8)+.001
    assert not json.loads(run(*cmd, *layers))["update"]
    run("assets", project, "--strict")
    report = project.parent / "Towers-ZoneP2P1.json"
    run("render", "--scene", world, "--region", "ZoneP2P1", "--backend", "cpu", "--quality", "live",
        "--width", "96", "--height", "54", "--threads", "1", "--headless", "--inspect", report,
        "-o", report.with_suffix(".png"))
    info = json.loads(report.read_bytes())
    assert info["triangles"] < 12600 and any(e["name"].startswith("Cluster3") for e in info["entities"])


def check(app, folder):
    def run(*args, ok=True):
        proc = subprocess.run([app, *args], text=True, capture_output=True, timeout=120)
        assert (proc.returncode == 0) == ok, (args, proc.stdout[-500:], proc.stderr[-500:])
        return proc.stdout if ok else proc.stderr

    project = folder / "Test Harbour"
    run("init", project, "--template", "scene")
    source = district(project)
    # A forward map source must travel with every near cell and acquire its layer prefix.
    text = source.read_text().replace("entity Salt {", "entity Salt { albedo_source=Grain;")
    grain = '    entity Grain { type=material; albedo_map="Leaves.png"; }\n'
    source.write_text(text.replace("    entity Jetty", grain + "    entity Jetty"))
    original = source.read_bytes()
    world = source.with_name("Harbour.tnw")
    cmd = ["assets", project, "--partition", source, "-o", world, "--json", "--cell", "12",
           "--near", "2", "--far", "17", "--stream"]
    plan = json.loads(run(*cmd, "--dry-run"))
    assert not world.exists() and plan["preview"] and not (project / "tenon.stream").exists()
    assert len(plan["world"]["regions"]) == 15
    assert "Unknown" in run(*cmd, "--always", "Absent", ok=False)
    for flags in [("--near", "18"), ("--far", "nan"), ("--cell", "0"), ("--ratio", "1.1")]:
        run(*cmd, *flags, ok=False)
    plan = json.loads(run(*cmd))
    assert len(plan["add"]) > 20 and not plan["preview"]
    assert (project / "tenon.stream").read_text() == "world assets/Harbour.tnw\n"
    data = json.loads(world.read_bytes())
    totals = data["grid"]["totals"]
    assert totals["cells"] == totals["proxies"] == 15 and totals["original"] > 2*totals["distant"]
    assert totals["moved"] == 16 and plan["world"] == data
    assert all(cell["proxy"]["error"] <= 0.121 for cell in data["grid"]["cells"])
    assert all("Leaves.png" in row["files"] for row in data["regions"])
    assert "15 regions" in run("world", world)
    run("assets", project, "--strict")
    before = world.stat().st_ino
    assert not json.loads(run(*cmd))["update"] and world.stat().st_ino == before
    for zone in ("ZoneN2N1", "ZoneP0P0"):
        report = folder / (zone+".json")
        run("render", "--scene", world, "--region", zone, "--backend", "cpu", "--quality", "live",
            "--width", "96", "--height", "54", "--threads", "1", "--headless", "--inspect", report,
            "-o", report.with_suffix(".png"))
        entities = {e["name"]: e for e in json.loads(report.read_bytes())["entities"]}
        assert "Flag" in entities and "Marker" in entities and "Jetty" in entities
        if zone == "ZoneP0P0":
            assert entities["CellP0P0__Salt"]["properties"]["albedo_source"] == "CellP0P0__Grain"
            assert "CellP0P0__Cargo" in entities and "CellP0P0__Stack7" in entities
            assert "CellN2N1__Proxy" in entities and "CellN2N1__Stack0" not in entities
            assert abs(entities["CellP0P0__Stack7"]["world"][7]-4.3) < 1e-6
        else:
            assert "CellN2N1__Stack0" in entities and "CellP2P1" not in entities
    run("world", source, ok=False)
    run("render", "--scene", world, "--region", "Nowhere", "--headless", ok=False)
    run("render", "--scene", source, "--region", "ZoneP0P0", "--headless", ok=False)
    hierarchy(run, project, source, data)
    for opts in (("Cargo", "bad"), ("Game", "enabled"), ("Absent", "local"),
                 ("Jetty", "world", "--carry", "Jetty", "enabled")):
        run(*cmd, "--carry", *opts, ok=False)
    change = json.loads(run(*cmd, "--ratio", "0.37", "--carry", "Cargo", "motion-only",
                            "--carry", "Jetty", "enabled"))
    transferred = json.loads(world.read_text())
    assert transferred["carry"] == [
        dict(name="Cargo", pose="world", enabled=False, motion=True), dict(name="Jetty", pose="none", enabled=True)]
    assert transferred["grid"]["options"]["always"] == ["Cargo", "Jetty"]
    assert transferred["grid"]["options"]["carry"] == transferred["carry"]
    run("world", world)
    assert "assets/Harbour.tnw" in change["update"] and source.read_bytes() == original
    blob = source.with_name("Harbour_CellP0P0.glb")
    digest = world.read_bytes()
    blob.write_bytes(b"edited")
    run(*cmd, ok=False)
    assert world.read_bytes() == digest and blob.read_bytes() == b"edited" and source.read_bytes() == original
    actor = source.parent / "Courier.glb"
    shutil.copyfile(ROOT / "samples/library/characters/Courier_L2.glb", actor)
    source.write_text(original.decode().replace("entity Cargo", """
    entity Crew {
        entity Guide { type=model; src="Courier.glb"; }
        entity Hat { type=box; pos=0,3,0; size=0.4,0.15,0.4; }
    }
    entity Cargo"""))
    alternate = world.with_name("Town.tnw")
    report = json.loads(run("assets", project, "--partition", source, "-o", alternate,
                            "--cell", "24", "--near", "0", "--far", "25", "--json"))
    assert not any("Crew" in cell["entities"] for cell in report["world"]["grid"]["cells"])
    assert "entity Crew" in (world.parent / "Town_Base.tnm").read_text()
    assert all("Courier.glb" in row["files"] for row in report["world"]["regions"])
    print("Grid ownership, dependency lists, near and distant draws, changed inputs and output protection OK", totals)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-grid-") as temp:
        check(Path(sys.argv[1]).resolve(), Path(temp))
