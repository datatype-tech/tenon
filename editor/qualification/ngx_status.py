"""Optional NGX capability hints. Only a completed renderer test can establish a passing verdict."""
import re


CAPABILITY = re.compile(
    r"^Tenon NGX: capability=(sr|rr|fg) available=(-1|0|1) update=(-1|0|1) "
    r"minimum=(\d{1,10})\.(\d{2,10}) init=(0x[0-9a-fA-F]{8}) query=(0x[0-9a-fA-F]{8})\r?$", re.M)


MEMORY = re.compile(
    r"^Tenon NGX: vram=(sr|rr|fg) (allocated|estimated)=(unknown|[0-9]{1,20}) "
    r"query=(0x[0-9a-fA-F]{8})\r?$", re.M)


def memory(log, observed, offsets):
    """Only attach optional counters to the same successful feature discovery."""
    for match in MEMORY.finditer(log):
        key, kind, value, code = match.groups()
        if key not in observed or not observed[key]["available"] or match.start() < offsets[key]:
            continue
        if (key == "fg") != (kind == "estimated") or bool(int(code, 16)) != (value == "unknown"):
            continue
        size = None if value == "unknown" else int(value)
        if size is not None and size >= 1 << 53:
            continue
        observed[key]["memory"] = dict(kind=kind, bytes=size, queryError=code if size is None else None)


def capabilities(log):
    """Keep feature discovery separate from a successful startup or a verified evaluation."""
    flags = {"-1": None, "0": False, "1": True}
    rows = {}
    offsets = {}
    for match in CAPABILITY.finditer(log):
        feature, available, update, major, minor, init, query = match.groups()
        if max(int(major), int(minor)) > 0xffffffff:
            continue
        minimum = f"{int(major)}.{int(minor):02d}" if int(major) else None
        offsets[feature] = match.start()
        rows[feature] = dict(available=flags[available], needsDriverUpdate=flags[update],
                             minimumDriver=minimum, initialization=init if int(init, 16) else None,
                             queryError=query if int(query, 16) else None)
    memory(log, rows, offsets)
    return rows


def diagnostic(log):
    """Skip the field for older modules and hosts which never initialized NGX."""
    observed = capabilities(log)
    return {"ngxCapabilities": observed} if observed else {}
