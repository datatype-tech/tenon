"""Retain verified replay artifacts and compare them with the SDK film tools."""
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory

from frame_contract import ARCHIVE_LIMIT
from probes import trace
from rules import LIVE, NGX, read

CHANNELS = {"cpu": "CPU 回放", "gpu": "Vulkan 计算光追", **{key: key.upper() for key in (*NGX, *LIVE)}}
CLIENTS = {"linux": "Linux", "windows": "Windows", "emulated": "Wine / 模拟"}


def regular(path, limit=16*1024*1024):
    if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= limit:
        raise ValueError("Missing, linked or oversized artifact: " + str(path))
    return path


def retain(args, collect):
    with TemporaryDirectory(dir=args.output.parent, prefix=".tenon-qa-") as tmp:
        stage = Path(tmp)/"results"
        stage.mkdir()

        def save(work, *names):
            for name in names:
                limit = ARCHIVE_LIMIT if name.endswith("-frames.zip") else 16 * 1024**2
                (stage/name).write_bytes(regular(work/name, limit).read_bytes())

        record = collect(args, save)
        data = json.dumps(record, indent=2, ensure_ascii=False, allow_nan=False)
        (stage/"record.json").write_text(data+"\n", encoding="utf-8")
        if args.output.exists() or args.output.is_symlink():
            raise ValueError("Choose a new output directory")
        stage.rename(args.output)
    return record


def comparison(commands, engine):
    cmd = commands.add_parser("compare", help="Compare verified device captures with the full Tenon SDK")
    cmd.set_defaults(engine=engine, png=True)
    cmd.add_argument("folders", nargs="+", type=Path, help="Candidate evidence directories")
    cmd.add_argument("--reference", required=True, type=Path, help="Baseline evidence directory")
    cmd.add_argument("--channel", action="append", choices=CHANNELS, help="Repeatable, default cpu")
    cmd.add_argument("--pixels", action="store_true", help="Embed RGBA8 pixel pairs")
    cmd.add_argument("--json", action="store_true", help="Print metrics and source hashes")
    cmd.add_argument("--tolerance", type=int, default=0, help="Channel tolerance in [0,255]")
    cmd.add_argument("--max-changed", type=int, help="Fail if a comparison exceeds the pixel limit")
    cmd.add_argument("-o", "--output", type=Path, required=True)


def verified(path, expected):
    data = regular(path).read_bytes()
    if sha256(data).hexdigest() != expected:
        raise ValueError("Digest mismatch for " + str(path))
    return data


def frames(path, backend, size):
    try:
        if trace(regular(path), backend, size):
            return
    except (KeyError, TypeError, AttributeError):
        pass
    raise ValueError("Expected four matching playback frames: " + str(path))


def check_player_trace(folder, key, metrics):
    """Reject a missing or changed original trace before exporting or comparing Live captures."""
    from live_checks import inspect_trace
    data = verified(folder/(key+".json"), metrics["traceSha256"])
    try:
        counters = inspect_trace(LIVE[key], data)
    except (KeyError, TypeError, AttributeError, IndexError) as error:
        raise ValueError("Invalid player trace in " + str(folder)) from error
    if metrics.get("pacing") != counters.get("pacing") or not all(metrics.get(k) == v for k, v in counters.items()):
        raise ValueError("Player trace differs from recorded evidence in " + str(folder))


def check_engine_trace(folder, key, metrics):
    """Earlier captures predate Vulkan presentation traces."""
    if "pacing" not in metrics and "traceSha256" not in metrics:
        return
    from pacing import engine_trace
    data = verified(folder/(key+".json"), metrics["traceSha256"])
    counters = engine_trace(key, data, metrics)
    if not all(metrics.get(k) == v for k, v in counters.items()):
        raise ValueError("Engine trace differs from recorded evidence in " + str(folder))


def capture(folder, record, key, destination):
    tests = {t["id"]: t for t in record["tests"]}
    source = dict(build=record["build"], system=record["system"], time=record["time"])
    label = "NVIDIA"
    hashes = record.get("sha256")
    binary = hashes.get("engine" if key in NGX else "client") if isinstance(hashes, dict) else None
    if not isinstance(binary, str) or not re.fullmatch("[0-9a-f]{64}", binary):
        raise ValueError("Missing test executable digest in " + str(folder))
    source["binary"] = binary
    if key in NGX or key in LIVE:
        row = tests.get(key)
        if not row or row["status"] != "pass":
            raise ValueError("No verified DLSS output in " + str(folder))
        image = row["metrics"]["sha256"]
        if "frameEvidence" in row["metrics"]:
            from frame_archive import verified as verify_archive
            verify_archive(folder, key, row["metrics"]["frameEvidence"])
        if key in NGX and "pacing" in row["metrics"]:
            check_engine_trace(folder, key, row["metrics"])
            source.update(trace=row["metrics"]["traceSha256"])
        if key in LIVE:
            m = row["metrics"]
            check_player_trace(folder, key, m)
            source.update(module=m["liveModuleSha256"], trace=m["traceSha256"])
            label = CLIENTS[m["platform"]] + " · " + m["adapter"][:38]
    else:
        ids = [k for k in CLIENTS if k in tests]
        if len(ids) != 1 or tests[ids[0]]["status"] != "pass":
            raise ValueError("Expected a successful client recording in " + str(folder))
        tag, = ids
        label = CLIENTS[tag]
        source["profile"] = record.get("clientProfile", "quick")
        size = (1920, 1080) if source["profile"] == "full-hd" else (320, 180)
        row = tests[tag]
        m = row["metrics"]
        source["recording"] = m["recording"]
        verified(folder/"game.tnr", m["recording"])
        frames(folder/"cpu.json", "cpu", size)
        frames(folder/"replay.json", "cpu", size)
        image = m["image"]
        verified(folder/"repeat.png", image)
        if key == "gpu":
            verified(folder/"cpu.png", image)
            row = tests.get(tag+"-gpu")
            gpu = row["metrics"] if row else {}
            if (gpu.get("computeVerified") is not True or gpu.get("frames") != 4
                    or row["status"] not in ("pass", "blocked")):
                raise ValueError("No completed compute replay in " + str(folder))
            frames(folder/"trace.json", "compute", size)
            image = gpu.get("sha256")
    destination.write_bytes(verified(folder/(key+".png"), image))
    source.update(id=row["id"], status=row["status"], image=image, channel=key)
    return source, label


def compare(args, parser):
    if not args.engine:
        parser.error("Use tenon qualify compare on a full SDK to inspect captures")
    if not 0 <= args.tolerance <= 255 or args.max_changed is not None and not 0 <= args.max_changed <= 16777216:
        parser.error("Expected --tolerance 0..255 and --max-changed 0..16777216")
    if args.output.suffix.lower() != ".html":
        parser.error("Supply -o FILE.html")
    channels = args.channel or ["cpu"]
    if len(args.folders) > 32 or len(channels) != len(set(channels)):
        parser.error("Supply up to 32 result directories and unique channels")
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"film"))
    from pack import package

    def record(path):
        return read(regular(path/"record.json", 131072))

    base = record(args.reference)
    args.shots = []
    with TemporaryDirectory(prefix="tenon-compare-") as temp:
        baselines = {}
        for key in channels:
            dest = Path(temp)/(key+".png")
            baselines[key] = (dest, *capture(args.reference, base, key, dest))
        for i, folder in enumerate(args.folders, 1):
            current = record(folder)
            for key in channels:
                path, a, left = baselines[key]
                dest = Path(temp)/(str(i)+key+".png")
                b, right = capture(folder, current, key, dest)
                if a.get("profile") != b.get("profile"):
                    raise ValueError("Capture profile differs from baseline: " + str(folder))
                if a.get("recording") != b.get("recording"):
                    raise ValueError("Input recording differs from baseline: " + str(folder))
                title = CHANNELS[key]+" · "+(left+" → " if left != right else "")+right
                if len(args.folders) > 1:
                    title = f"{i} / "+title
                args.shots.append(dict(file=dest, reference=path, label=title, sources=[a, b]))
        return package(args)
