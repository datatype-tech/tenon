"""Produce real reference renders at the exact phases sampled by an engine NGX qualification run."""
from hashlib import sha256
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo

from frame_archive import manifest, recorded
from frame_contract import ARCHIVE_LIMIT, PROFILES, describe
from probes import capture, run
from review_score import key as phase
from review_input import read, timeline


def arguments(commands, engine):
    cmd = commands.add_parser("reference", help="Render a time-aligned reference for a verified engine NGX channel")
    cmd.set_defaults(engine=engine.resolve())
    cmd.add_argument("folder", type=Path, help="Engine qualification directory with --frame-evidence")
    cmd.add_argument("--channel", choices=PROFILES, required=True)
    cmd.add_argument("--backend", choices=("cpu", "compute", "vulkan"), default="cpu")
    cmd.add_argument("--device", type=int, help="Vulkan adapter index")
    cmd.add_argument("--spp", type=int, default=1, help="Reference samples per pixel, 1 to 16")
    cmd.add_argument("-o", "--output", type=Path, required=True, help="New ZIP for the editor or qualify score")


def grid(view):
    """Pick the smallest uniform rate representing every intermediate timestamp exactly."""
    for factor in range(2, 7):
        mapped = [phase(row, factor) for row in view["items"]]
        if None not in mapped:
            indices = [item[0] for item in mapped]
            if indices != sorted(set(indices)):
                break
            return factor, indices
    raise ValueError("Sampled slots do not share an exact 2x to 6x time grid")


def plan(channel, view, digest, backend, spp):
    factor, indices = grid(view)
    size = f'{view["width"]}x{view["height"]}'
    frames = [dict(index=i, source="rendered", file=f"frame_{i:06}.png", input=size, ms=None) for i in indices]
    doc = dict(version=2, width=view["width"], height=view["height"], backend=backend, orbit=view["orbit"],
               rendered=(view["rendered"]-1)*factor+1, generated=0, stride=1, images="rendered", items=frames,
               samplingHz=30*factor, grid=dict(channel=channel, source=digest, scale=factor, spp=spp))
    timeline(doc)
    return doc


def render(engine, doc, device, root):
    """The Gallery probe has a stateless camera. Absolute frame numbers preserve its seed and angle."""
    settings = doc["grid"]
    camera = ["--scene", "gallery", "--orbit", str(9/settings["scale"])] if doc["orbit"] else [
        "--scene", "prologue", "--time", "0.8"]
    sequence = root / "frames"
    selected = [] if device is None else ["--device", str(device)]
    cmd = [engine, "render", "--headless", "--backend", doc["backend"], *selected, *camera,
           "--width", str(doc["width"]), "--height", str(doc["height"]), "--spp", str(settings["spp"]),
           "--history", "0", "--bounces", "1", "--fps", str(doc["samplingHz"]), "--sequence", sequence]
    size = (doc["width"], doc["height"])
    final = doc["rendered"] - 1
    output = root / "final.png"
    indices = ",".join(str(row["index"]) for row in doc["items"])
    batch = [*cmd, "--frames", str(final+1), "--frame-set", indices, "-o", output]
    code, log = run(batch, root)
    if code == 77:
        print("Reference backend unavailable. " + log[-360:])
        return 77
    if code or "VUID-" in log or "Validation Error" in log:
        raise ValueError("Reference render failed. " + log[-480:])
    if capture(output, size) != capture(sequence / f"frame_{final:06}.png", size):
        raise ValueError("Reference sequence and final render differ")
    expected = {row["file"] for row in doc["items"]}
    if not sequence.is_dir() or {p.name for p in sequence.iterdir()} != expected:
        raise ValueError("The reference renderer did not complete the requested time grid")
    target = root / "reference.zip"
    with ZipFile(target, "x") as archive:
        for row in doc["items"]:
            path = sequence / row["file"]
            archive.writestr(ZipInfo(path.name), path.read_bytes())
        archive.writestr(ZipInfo("review.json"), manifest(doc))
    if target.stat().st_size > ARCHIVE_LIMIT:
        raise ValueError("Oversized reference archive")
    verified, _, digest = read(target)
    if verified != doc:
        raise ValueError("The reference did not survive archive validation")
    return digest


def reference(args, parser):
    if args.output.suffix.lower() != ".zip" or not 1 <= args.spp <= 16:
        parser.error("Expected 1 to 16 samples per pixel and -o NEW.zip")
    if args.device is not None and (args.device < 0 or args.backend == "cpu"):
        parser.error("--device requires a non-negative index and a Vulkan backend")
    record, channel, archive = recorded(args.folder, args.channel)
    hashes = record.get("sha256")
    if not isinstance(hashes, dict) or hashes.get("engine") != sha256(args.engine.read_bytes()).hexdigest():
        raise ValueError("Reference requires the engine executable recorded in the original qualification")
    view = describe(args.channel, channel["frameEvidence"])
    doc = plan(args.channel, view, sha256(archive).hexdigest(), args.backend, args.spp)
    del archive
    with TemporaryDirectory(dir=args.output.parent.resolve(), prefix=".tenon-reference-") as folder:
        root = Path(folder)
        digest = render(args.engine, doc, args.device, root)
        if digest == 77:
            return 77
        os.link(root / "reference.zip", args.output)
    print(f'{args.channel} | {args.backend} | {doc["samplingHz"]} Hz | {len(doc["items"])} real frames | {digest}')
    return 0
