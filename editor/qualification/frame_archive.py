"""Retain interpolated and rendered frames from the same presentation run for offline inspection."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
from zipfile import BadZipFile, ZipFile, ZipInfo, ZIP_STORED

from frame_contract import ARCHIVE_LIMIT, CHANNELS, SIZE, describe, interval, validate_archive
from probes import capture, png_digest, run
from profiles import LIVE, NGX, fixed_factor


def manifest(review):
    return json.dumps(review, indent=2).encode("utf-8")


def filename(key):
    if key not in CHANNELS:
        raise ValueError("Expected a frame generation profile")
    return f"{key}-frames.zip"


def capture_fields(key, metrics):
    evidence = {k: metrics[k] for k in ("input", "inputs", "minimum", "targetFps", "factors", "maximum")
                if k in metrics}
    evidence["stride"] = interval(key)
    return evidence


def recorded_slots(metrics, review, log):
    items = review["items"]
    records = re.findall(r"Tenon NGX: archived serial=(\d+) slot=(\d+)\b", log)
    slots = [(item["index"] + 1, item["slot"]) for item in items if "slot" in item]
    if metrics.get("generated") != review["generated"] or [(int(i), int(n)) for i, n in records] != slots:
        raise ValueError("Interpolated samples differ from the NGX trace")
    return slots


def package(key, metrics, directory, output, log, destination):
    """Only accept the exact driver slot order, names, PNG dimensions and final displayed image."""
    evidence = capture_fields(key, metrics)
    review = describe(key, evidence)
    items = review["items"]
    slots = recorded_slots(metrics, review, log)
    if directory.is_symlink() or not directory.is_dir() or sorted(directory.iterdir()) != [
            directory / item["file"] for item in items]:
        raise ValueError("Missing or unexpected sampled files")
    final = capture(output, SIZE)
    digests = []
    with ZipFile(destination, "x") as archive:
        for item in items:
            path = directory / item["file"]
            if path.is_symlink() or not path.is_file() or path.stat().st_size > 9 * 1024**2:
                raise ValueError("Invalid sample file")
            data = path.read_bytes()
            digests.append(png_digest(data, SIZE))
            archive.writestr(ZipInfo(path.name), data)
        archive.writestr(ZipInfo("review.json"), manifest(review))
    if digests[-1] != final or destination.stat().st_size > ARCHIVE_LIMIT:
        raise ValueError("Mismatched final render or oversized archive")
    if not slots:
        return None
    evidence.update(sha256=sha256(destination.read_bytes()).hexdigest(), digests=digests)
    validate_archive(key, evidence)
    return evidence


def sample(key, command, folder):
    """Run separately so that GPU readback and file writes do not influence the primary timing probe."""
    from ngx_checks import inspect_trace
    folder = Path(folder)
    root = folder / (key + "-review")
    root.mkdir()
    output, frames = root / "final.png", root / "frames"
    code, log = run([*command, "--sequence", frames, "--sequence-stride", str(interval(key)),
                     "--sequence-generated", "on", "-o", output], folder, {"TENON_NGX_TRACE": "1"})
    if code == 77:
        return None, log[-480:]
    if code or "VUID-" in log or "Validation Error" in log:
        raise ValueError("Frame capture failed. " + log[-430:])
    recorded = inspect_trace(key, NGX[key], log, fixed_factor(key))
    data = package(key, recorded, frames, output, log, folder / filename(key))
    return data, "" if data else "No generated frame in the sampled adaptive intervals"


def verified(folder, key, evidence):
    """Verify binary content against the qualification record before handing it to the editor."""
    from evidence import regular
    review = validate_archive(key, evidence)
    data = regular(folder / filename(key), ARCHIVE_LIMIT).read_bytes()
    if sha256(data).hexdigest() != evidence["sha256"]:
        raise ValueError("Frame archive SHA-256 mismatch")
    if key in LIVE:
        from live_samples import verify_trace
        verify_trace(folder, key, evidence)
    if contents(data, review) != evidence["digests"]:
        raise ValueError("Frame image SHA-256 mismatch")
    return data


def contents(data, review):
    names = [item["file"] for item in review["items"]]
    try:
        with ZipFile(BytesIO(data)) as archive:
            if archive.namelist() != names + ["review.json"] or any(
                    f.compress_type != ZIP_STORED or f.file_size != f.compress_size or
                    f.flag_bits or f.file_size > 9 * 1024**2 for f in archive.infolist()):
                raise ValueError("Invalid frame archive directory")
            if archive.getinfo("review.json").file_size > 32768:
                raise ValueError("Oversized frame manifest")
            actual = json.loads(archive.read("review.json"))
            if json.dumps(actual, sort_keys=True, allow_nan=False) != json.dumps(review, sort_keys=True):
                raise ValueError("Frame archive manifest mismatch")
            return [png_digest(archive.read(name), SIZE) for name in names]
    except (BadZipFile, EOFError) as exc:
        raise ValueError("Invalid frame archive") from exc


def arguments(commands):
    cmd = commands.add_parser("frames", help="Verify a sampled NGX archive and copy it for the editor")
    cmd.add_argument("folder", type=Path, help="Directory containing record.json and the original files")
    cmd.add_argument("--channel", choices=CHANNELS, required=True)
    cmd.add_argument("-o", "--output", type=Path, required=True)


def recorded(folder, channel):
    """Verify the primary probe and its separate image capture before export or replay."""
    from evidence import check_engine_trace, check_player_trace, regular, verified as original
    from rules import read
    record = read(regular(folder / "record.json", 131072))
    row = next((t for t in record["tests"] if t["id"] == channel and t["status"] == "pass"), None)
    if not row or not row["metrics"].get("frameEvidence"):
        raise ValueError("No sampled archive for this profile")
    metrics = row["metrics"]
    original(folder / (channel + ".png"), metrics["sha256"])
    if channel in LIVE:
        check_player_trace(folder, channel, metrics)
    else:
        check_engine_trace(folder, channel, metrics)
    return record, metrics, verified(folder, channel, metrics["frameEvidence"])


def export(args):
    if args.output.suffix.lower() != ".zip":
        raise ValueError("Supply -o FILE.zip")
    _, metrics, archive = recorded(args.folder, args.channel)
    with args.output.open("xb") as stream:
        stream.write(archive)
    print(f"{args.channel} · {len(metrics['frameEvidence']['digests'])} PNG · {sha256(archive).hexdigest()}")
    return 0
