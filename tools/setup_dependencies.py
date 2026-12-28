"""Prepare a pinned compiler and verified source archives for a Tenon build."""
import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PINS = json.loads((ROOT / "tools/dependencies.json").read_text(encoding="utf-8"))
HOSTED = os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"


def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def archive(folder, name, offline):
    item = PINS["archives"][name]
    target = folder / (name + (".zip" if item["url"].endswith(".zip") else ".tar.gz"))
    if target.is_file() and sha256(target) == item["sha256"]:
        print("Cached", target.name)
        return
    if offline:
        raise ValueError(f"Missing or stale archive {target}")
    with tempfile.TemporaryDirectory(dir=folder) as scratch:
        temp = Path(scratch) / "data"
        run("curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
            "--retry", "3", "--connect-timeout", "30", "--max-time", "900", "-o", temp, item["url"])
        if sha256(temp) != item["sha256"]:
            raise ValueError(f"SHA-256 mismatch for {name}")
        os.replace(temp, target)
    print("Verified", target.name)


def compiler(folder, jobs, offline):
    revision = PINS["bid"]
    src = folder / ("bid-" + revision)
    if not src.is_dir():
        if offline:
            raise ValueError(f"Missing compiler checkout {src}")
        with tempfile.TemporaryDirectory(dir=folder) as staging:
            temp = Path(staging) / "src"
            run("git", "init", "-q", temp)
            run("git", "-C", temp, "fetch", "--depth=1", "--no-tags",
                "https://github.com/datatype-tech/bid.git", revision)
            run("git", "-C", temp, "checkout", "-q", "--detach", "FETCH_HEAD")
            temp.rename(src)
    if subprocess.check_output(["git", "-C", src, "rev-parse", "HEAD"], text=True).strip() != revision:
        raise ValueError("Unexpected Bid compiler revision")
    run("git", "-C", src, "diff", "--exit-code", "HEAD", "--quiet")
    build = src / "build"
    llvm = subprocess.check_output(["llvm-config-18", "--cmakedir"], text=True).strip()
    run("cmake", "-S", src, "-B", build, "-G", "Ninja", "-DCMAKE_BUILD_TYPE=Release", "-DLLVM_DIR=" + llvm)
    run("cmake", "--build", build, "--parallel", str(jobs), "--target", "bid", "bid-bind")
    run(build / "bid", "--version")
    if os.environ.get("GITHUB_PATH") and os.environ.get("GITHUB_ACTIONS") == "true":
        with open(os.environ["GITHUB_PATH"], "a", encoding="utf-8") as stream:
            print(build, file=stream)
    print('export PATH=' + shlex.quote(str(build)) + ':"$PATH"')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--offline", action="store_true", help="Only use previously verified local inputs")
    parser.add_argument("--archives-only", action="store_true", help="Skip installing packages and building Bid")
    parser.add_argument("--system", action=argparse.BooleanOptionalAction, default=HOSTED,
                        help="Install Ubuntu packages (default on GitHub-hosted runners only)")
    parser.add_argument("--cpu-only", action="store_true")
    parser.add_argument("--portable", action="store_true", default=HOSTED)
    parser.add_argument("--video", action="store_true", default=HOSTED)
    parser.add_argument("--ship", action="store_true", default=HOSTED)
    parser.add_argument("--arm64", action="store_true", help="add the ARM64 player toolchain to --system")
    parser.add_argument("--root", type=Path, default=ROOT / "build-deps")
    opts = parser.parse_args()
    if not 1 <= opts.jobs <= 64:
        parser.error("--jobs must be in 1..64")
    if opts.system and not (opts.archives_only or opts.offline):
        flags = [f"--{name}" for name in ("portable", "video", "ship", "arm64") if getattr(opts, name)]
        if opts.cpu_only:
            flags.append("--cpu-only")
        run("sudo", "sh", "tools/install-ubuntu.sh", *flags)
        run("sudo", "apt-get", "install", "-y", "--no-install-recommends", "llvm-18-dev", "libzstd-dev")
    root = opts.root.resolve()
    downloads = root / "downloads"
    downloads.mkdir(parents=True, exist_ok=True)
    names = [n for n in PINS["archives"] if not opts.cpu_only or n != "vulkan_headers"]
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(opts.jobs, 4)) as workers:
        list(workers.map(lambda name: archive(downloads, name, opts.offline), names))
    if not opts.archives_only:
        compiler(root, opts.jobs, opts.offline)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Tenon bootstrap: {error}")
