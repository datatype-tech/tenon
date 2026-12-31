"""A linked virtual map follows the receiver's view and shares the original residency and feedback."""
import ctypes as ct
import json
import subprocess

from asset_packs import cli, project
from common import EXE, check, run
from mipstream import gradient


def build(assets, tiled):
    image = assets / "ramp.png"
    image.write_bytes(gradient())
    for name, space in [("Color", "srgb"), ("Data", "linear")]:
        target = assets / (name + ".tvt")
        subprocess.run([EXE, "mipmap", image, "--space", space, "-o", target, *(["--tiles"] if tiled else [])],
                       check=True, text=True, capture_output=True, timeout=60)


def binding(assets):
    """Select a TVT before the first upload, share demand and restore the default."""
    dll = ct.CDLL(str(EXE.parent.parent / "lib/libtenon_native.so"))
    i, h, s = ct.c_int32, ct.c_int64, ct.c_char_p

    def fn(key, *args, result=i):
        f = getattr(dll, "tenon_texture_" + key)
        f.argtypes, f.restype = args, result
        return f

    atlas = fn("create", result=h)()
    assert atlas > 0
    stream = fn("stream", h, i, i, s)
    route = fn("route", h, i, i, i)
    initial = fn("define", h, i, i, i)
    level = fn("level", h, i, i)
    demand = fn("demand", h, i, i)
    metric = fn("metric", h, i, result=h)
    advance = fn("advance", h, i, i)

    def step(target, pixels):
        assert demand(atlas, target, pixels) and advance(atlas, 2048, 128)
        assert metric(atlas, 7) == 1 and not metric(atlas, 8)

    try:
        assert stream(atlas, 9, 0, bytes(assets / "Color.tvt"))
        assert not initial(atlas, 1, 0, 4)
        assert initial(atlas, 1, 0, 9) and route(atlas, 1, 0, 9) == 2
        assert level(atlas, 1, 0) == level(atlas, 9, 0) == 3
        assert not route(atlas, 2, 0, 1)
        step(1, 512)
        assert level(atlas, 1, 0) == level(atlas, 9, 0) == 0
        resident, read = metric(atlas, 0), metric(atlas, 2)
        assert route(atlas, 2, 0, 9) == 1
        assert demand(atlas, 1, 256)
        step(2, 512)
        assert metric(atlas, 0) == resident and metric(atlas, 2) == read
        assert route(atlas, 1, 0, 1) == 1 and level(atlas, 1, 0) == -1
        step(1, 512)
        assert metric(atlas, 0) < resident and level(atlas, 2, 0) == 3
        assert route(atlas, 1, 0, -1) == 1
        step(1, 512)
        assert metric(atlas, 0) == resident and level(atlas, 1, 0) == 0
    finally:
        fn("release", h, result=None)(atlas)


def compare(root, backend):
    for tiled in (False, True):
        home = project(root / ("Pages" if tiled else "Mip"))
        assets = home / "assets"
        assets.mkdir()
        build(assets, tiled)
        if backend == "cpu":
            binding(assets)
        stage = assets / "Wall.tnm"
        opts = "mip_feedback=1;" if tiled else ""
        colors = ("albedo", "emissive")
        names = (*colors, "normal", "metal_rough", "occlusion")
        files = "".join(f'{key}_map="{"Color" if key in colors else "Data"}.tvt";' for key in names)
        refs = "".join(f"{key}_source=Source;" for key in names)

        def render(link):
            own, other = (refs, files + opts) if link else (files + opts, "")
            stage.write_text(f"""level Wall {{
    entity Eye {{type=camera; pos=0.3,-0.3,1; target=0.3,-0.3,0; fov=35;}}
    entity Sun {{type=sun; direction=0.2,-0.4,-1; color=1.8,1.55,1.32;}}
    entity Receiver {{type=material; color=1,1,1; alpha=mask; cutoff=0.4; {own}}}
    entity Panel {{type=box; size=3,3,0.2; material=Receiver;}}
    entity Source {{type=material; {other}}}
}}""")
            graph = cli(home, "--strict")
            assert len([e for e in graph["edges"] if e["field"].endswith("_source")]) == 5 * link
            out = home / ("indirect.png" if link else "direct.png")
            trace = out.with_suffix(".json")
            run("--scene", stage, "--width", 160, "--height", 90, "--spp", 1, "--bounces", 0,
                "--frames", 5, "--trace", trace, "-o", out, backend=backend, allow_skip=True)
            rows = [e["args"]["mips"] for e in json.loads(trace.read_bytes())["traceEvents"] if e["name"] == "trace"]
            assert len(rows) == 5 and rows[-1]["count"] == 2 and rows[-1]["promotions"] > 0
            for row in rows:
                for detail in row.get("coverage", {}).get("maps", []):
                    donor = detail.pop("material")
                    requests = detail.pop("requests")
                    assert not detail["extraRequests"] and requests
                    assert all(src == donor and (dest != src) == link and 0 < px <= 8192
                               for dest, _, src, px in requests)
                    detail["usage"] = [(dest, slot, px) for dest, slot, _, px in requests]
            return out.read_bytes(), rows

        plain, before = render(False)
        linked, after = render(True)
        assert plain == linked and before == after, (backend, tiled, before[-1], after[-1])
        print(backend, "tiles" if tiled else "mips", len(plain), "identical pixels and 5 residency traces")


if __name__ == "__main__":
    check({"stream_links": lambda p: compare(p, "cpu"), "stream_links_vk": lambda p: compare(p, "vulkan"),
           "stream_links_compute": lambda p: compare(p, "compute")})
