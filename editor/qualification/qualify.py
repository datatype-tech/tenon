"""Record local player checks or combine evidence from multiple devices."""
import argparse
from base64 import b64encode
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import platform
import re
import sys

from probes import desktop, full

HERE = Path(__file__).resolve().parent
FORMAT = "tenon.hardware/1"
CHECKS = ("devices", "cpu", "rtx", "dlss", "linux", "linux-gpu", "windows", "windows-gpu",
          "emulated", "emulated-gpu", "webgpu", "android", "touch", "playstation", "audio")


def validate(record):
    if not isinstance(record, dict) or record.get("schema") != FORMAT:
        raise ValueError("Expected a Tenon hardware record")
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
        if row["status"] == "pass":
            check_pass(row["id"], row["metrics"], row["detail"])
    passed = {t["id"] for t in rows if t["status"] == "pass"}
    for key, required in (("dlss", "rtx"), ("linux-gpu", "linux"), ("windows-gpu", "windows")):
        if key in passed and required not in passed:
            raise ValueError(key + " requires a matching " + required + " test")
    return record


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
    if key == "dlss" and (metrics.get("evaluations") != 3 or type(metrics.get("resets")) is not int
                          or metrics["resets"] != 1 or not digest("sha256")):
        raise ValueError("Incomplete NGX evaluation")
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
    if path.stat().st_size > 131072:
        raise ValueError("A hardware record must fit in 128 KiB")
    return validate(json.loads(path.read_text(encoding="utf-8-sig")))


def collect(args):
    if not (args.engine or args.client):
        raise ValueError("Specify a --client executable or --engine")
    tests = []
    hashes = {}
    for name, exe in (("engine", args.engine), ("client", args.client)):
        if exe:
            hashes[name] = sha256(exe.read_bytes()).hexdigest()
    if args.engine:
        tests.extend(full(args.engine.resolve(), args.device))
    if args.client:
        tests.extend(desktop(args.client.resolve(), args.wine))
    return validate({"schema": FORMAT, "build": args.build, "time": datetime.now(timezone.utc).isoformat(),
                     "system": f"{platform.system()} {platform.release()} · {platform.machine()}",
                     "sha256": hashes, "tests": tests})


def page(records):
    payload = json.dumps(records, ensure_ascii=False, allow_nan=False).replace("<", "\\u003c")
    html = (HERE/"matrix.html").read_text(encoding="utf-8")
    for name, token in (("matrix.css", "STYLE"), ("matrix.js", "VIEWER")):
        source = (HERE/name).read_text(encoding="utf-8")
        checksum = b64encode(sha256(source.encode("utf-8")).digest()).decode("ascii")
        html = html.replace(f"/*{token}*/", source).replace(token + "_HASH", "'sha256-" + checksum + "'")
    return html.replace("/*RECORDS*/", payload)


def main(argv):
    engine = None
    if argv and Path(argv[0]).name == "tenon":
        engine = Path(argv.pop(0))
    parser = argparse.ArgumentParser(prog="tenon qualify", description=__doc__)
    commands = parser.add_subparsers(required=True, dest="command")
    run = commands.add_parser("run", help="Verify the local engine or a packaged desktop player")
    run.add_argument("--engine", type=Path, default=engine)
    run.add_argument("--client", type=Path, help="Path to game-live, a Linux live export, or game.exe")
    run.add_argument("--wine", help="Wine executable to test an emulated Windows client")
    run.add_argument("--device", type=int, help="NVIDIA device index from --list-devices")
    run.add_argument("--build", default="local", help="Build or release identifier")
    report = commands.add_parser("report", help="Create a self-contained local hardware matrix")
    report.add_argument("records", type=Path, nargs="*")
    kit = commands.add_parser("kit", help="Portable report kit with optional native Windows checks")
    kit.add_argument("--client", type=Path, help="Bundle an exported game.exe and a native Windows runner")
    kit.add_argument("--build", help="Build or release identifier for the bundled client")
    for cmd in (run, report, kit):
        cmd.add_argument("-o", "--output", type=Path, required=True)
    for cmd in (run, report):
        cmd.add_argument("--require", action="append", choices=CHECKS, default=[],
                         help="Return 77 for a missing or blocked check. Repeatable.")
    args = parser.parse_args(argv)
    if args.output.exists() or args.output.is_symlink():
        parser.error("Output already exists")
    if args.command == "kit":
        from kit import bundle
        bundle(args, page([]))
        return 0
    if args.command == "report":
        if len(args.records) > 64:
            parser.error("At most 64 records per report")
        records = [read(path) for path in args.records]
        if args.require and len({r["build"] for r in records}) > 1:
            parser.error("Do not combine different builds for a required check")
        content = page(records)
    else:
        if args.device is not None and (args.device < 0 or not args.engine):
            parser.error("--device needs an engine and a nonnegative index")
        if args.wine and (not args.client or args.client.suffix.lower() != ".exe"):
            parser.error("--wine needs a Windows client")
        records = [collect(args)]
        content = json.dumps(records[0], indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    with args.output.open("x", encoding="utf-8") as stream:
        stream.write(content)
    rows = [t for record in records for t in record["tests"]]
    for t in rows:
        print(f'{t["id"]:16} {t["status"]:8} {t["detail"].splitlines()[0] if t["detail"] else ""}')
    if any(t["status"] == "fail" for t in rows):
        return 1
    missing = set(args.require) - {t["id"] for t in rows if t["status"] == "pass"}
    if missing:
        print("Pending " + ", ".join(sorted(missing)), file=sys.stderr)
        return 77
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except (OSError, ValueError, OverflowError, RecursionError) as error:
        sys.exit("Tenon qualification: " + str(error))
