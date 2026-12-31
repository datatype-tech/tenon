"""Parse bounded reports and resolve only matching local ELF images."""
from collections import defaultdict
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "portable"))
from crash_symbols import archive, identify, run, tool  # noqa: E402

HEADER = re.compile(r"TENON-CRASH 1 (x86_64|aarch64) (SIG(?:ABRT|ILL|FPE|BUS|SEGV))")
LOCATION = re.compile(r"(-|(?:[0-9a-f]{2}){1,32}) ([A-Za-z0-9._-]{1,95}) ([0-9a-f]{16})")


def read(path):
    with path.open("rb") as stream:
        raw = stream.read(16385)
    if len(raw) > 16384:
        raise ValueError(f"Oversized crash report: {path}")
    lines = raw.decode("ascii").splitlines()
    head = HEADER.fullmatch(lines[0]) if lines else None
    if not head:
        raise ValueError(f"Unknown crash report format: {path}")
    complete = lines[-1] == "END"
    records = lines[1:-1] if complete else lines[1:]
    if not 1 <= len(records) <= 64:
        raise ValueError("Expected 1 to 64 crash locations")
    frames = []
    for line in records:
        record = LOCATION.fullmatch(line)
        if not record:
            raise ValueError(f"Malformed location in {path}")
        key, module, offset = record.groups()
        frames.append(dict(buildId=key, module=module, address="0x" + offset,
                           function=None, source=None))
    return dict(file=path.name, arch=head[1], signal=head[2], complete=complete, frames=frames)


def symbolize(reports, directories, originals):
    """Group frames by build ID. Module labels in the capture never select a file."""
    images, locations = {}, defaultdict(list)
    for report in reports:
        for frame in report["frames"]:
            key = frame["buildId"]
            if key != "-":
                locations[(report["arch"], key)].append(frame)
    for path in originals:
        target = identify(path, True)
        if target not in locations:
            raise ValueError(f"ELF build ID does not match any recorded frame: {path}")
        images[target] = path
    for root in directories:
        if root.is_symlink() or not root.is_dir():
            raise ValueError(f"Expected a local symbol directory: {root}")
        for target in locations:
            candidate = root / (target[1] + ".debug")
            if candidate.is_symlink():
                raise ValueError("Unexpected linked symbol file")
            if candidate.is_file():
                if identify(candidate, True) != target:
                    raise ValueError(f"Symbol build ID mismatch: {candidate}")
                images.setdefault(target, candidate)
    for target, path in images.items():
        frames = locations[target]
        for i in range(0, len(frames), 256):
            group = frames[i:i+256]
            command = [tool(target[0], "addr2line"), "-f", "-C", "-e", path]
            output = run([*command, *(f["address"] for f in group)]).splitlines()
            if len(output) != 2 * len(group):
                raise ValueError(f"Unexpected addr2line output for {path}")
            for j, frame in enumerate(group):
                function, source = output[2*j:2*j+2]
                if function != "??":
                    frame["function"] = function
                if not source.startswith("??"):
                    frame["source"] = source.split("/")[-1]
    for report in reports:
        frames = report["frames"]
        report["resolved"] = sum(bool(f["function"] or f["source"]) for f in frames)
        report["focus"] = next((i for i, f in enumerate(frames)
                                if f["module"] in ("application", "libtenon_native.so")), 0)


def summary(reports):
    groups = defaultdict(list)
    for i, report in enumerate(reports):
        f = report["frames"][report["focus"]]
        identity = f["buildId"] if f["buildId"] != "-" else str(i)
        groups[(report["arch"], report["signal"], identity, f["address"])].append(i)
    return dict(version=1, reports=reports, groups=sorted(groups.values(), key=len, reverse=True))
