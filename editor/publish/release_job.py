"""Collect a release and its manifest in the job's private staging directory."""
import json
from pathlib import Path
import sys
import time

from archives import compress
from delta import build as build_patch
from products import video_command, artifacts, capture

TOOLS = Path(__file__).resolve().parents[2] / "portable"


def export(jobs, data, args, temp):
    task = data["target"]
    out = temp / "ready"
    out.mkdir()
    if task == "patch":
        update = build_patch(jobs, data, args, temp, out)
    elif task == "debug":
        jobs.stage("diagnose")
        extra, files = capture(out, jobs.name, data["tape"] < 0)
        jobs.run(jobs.engine, "run", jobs.root, "--release", *args, *extra)
        if not all(f.is_file() and f.stat().st_size for f in files):
            raise ValueError("Game did not write the full frame report")
    elif task == "video":
        jobs.stage("render")
        movie = out / (jobs.name + "." + data["format"])
        jobs.run(*video_command(jobs.engine, jobs.root, movie, data, args))
    else:
        jobs.stage("compile")
        staged = temp / "package"
        package = (jobs.engine, "package", jobs.root, "--target", task, "-o", staged)
        if "adapters" in data:
            from adapter_release import audit
            jobs.run(*package, adapters=data["adapters"])
            audit(staged, task, data["adapters"])
        else:
            jobs.run(*package)
        jobs.stage("pack")
        for platform in (("web", "windows", "linux") if task == "all" else (task,)):
            path = staged / platform if task == "all" else staged
            compress(path, out, jobs.name, platform, jobs.check)
            if platform == "web":
                jobs.run(sys.executable, "-B", TOOLS / "standalone.py", path)
                (path / "offline.html").rename(out / (jobs.name + ".html"))
    jobs.stage("hash")
    row = {"target": task, "id": jobs.job["id"], "files": artifacts(out, jobs.check),
           "created_us": time.time_ns() // 1000, "created": time.strftime("%Y-%m-%d %H:%M:%S"), "settings": data}
    if task == "patch":
        row["patch"] = update
    if data.get("tape", -1) >= 0:
        row["replay"] = jobs.tapes[data["tape"]].relative_to(jobs.root).as_posix()
    (out / "release.json").write_text(json.dumps(row, ensure_ascii=False, indent=2) + "\n",
                                       encoding="utf8")
    return out, row
