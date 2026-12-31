"""Validate desktop player frame archives against a second presentation trace."""
from hashlib import sha256
import re

from evidence import regular
from frame_archive import capture_fields, contents, filename, recorded_slots
from frame_contract import ARCHIVE_LIMIT, SIZE, describe, validate_archive
from probes import capture, run
from profiles import LIVE, check_profile


def trace_name(channel):
    return filename(channel)[:-4] + ".json"


def verify_trace(folder, channel, evidence):
    """Preserve the secondary run separately because its input sizes and adaptive factors can differ."""
    from live_checks import inspect_trace
    from evidence import verified
    key = LIVE[channel]
    data = verified(folder / trace_name(channel), evidence["traceSha256"])
    try:
        metrics = inspect_trace(key, data)
        check_profile(key, dict(metrics, sha256=evidence["digests"][-1], traceSha256=evidence["traceSha256"]), True)
    except (KeyError, TypeError, AttributeError, IndexError) as error:
        raise ValueError("Invalid secondary player trace") from error
    fields = capture_fields(key, metrics)
    if any(evidence.get(name) != value for name, value in fields.items()):
        raise ValueError("Secondary player trace differs from sampled evidence")


def sample(channel, command, folder, env, primary):
    """Collect a separate run on the original physical device with the same mode and game."""
    from live_checks import inspect_trace
    key = LIVE[channel]
    trace = trace_name(channel)
    final = channel + "-frames.png"
    archive = filename(channel)
    code, log = run([*command, "--trace", trace, "--capture", final, "--frames-zip", archive], folder, env)
    if code == 77:
        return None, log[-480:]
    if code or any(s in log for s in ("TEST ONLY", "VUID-", "Validation Error")):
        raise ValueError("Live frame capture failed. " + log[-420:])
    adapter = re.search(r"Tenon \| Vulkan compute RT \| ([^\r\n]+)", log)
    device = re.search(r"Tenon \| Vulkan adapter \| type=([12]) vendor=0x10de\b", log)
    if (not adapter or adapter[1] != primary["adapter"] or
            not device or int(device[1]) != primary["deviceType"]):
        raise ValueError("Live frame capture adapter mismatch")
    raw = regular(folder / trace).read_bytes()
    metrics = inspect_trace(key, raw, log)
    image = capture(folder / final, SIZE)
    check_profile(key, dict(metrics, sha256=image, traceSha256=sha256(raw).hexdigest()), True)
    fields = capture_fields(channel, metrics)
    review = describe(channel, fields)
    slots = recorded_slots(metrics, review, log)
    data = regular(folder / archive, ARCHIVE_LIMIT).read_bytes()
    digests = contents(data, review)
    if image != digests[-1]:
        raise ValueError("Last archived player screenshot differs from the submitted frame")
    if not slots:
        return None, "No generated frame in the sampled adaptive intervals"
    fields.update(sha256=sha256(data).hexdigest(), digests=digests, traceSha256=sha256(raw).hexdigest())
    validate_archive(channel, fields)
    return fields, ""
