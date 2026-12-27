"""Exercise the TVG package format independently of the graphics drivers."""
from io import BytesIO
from pathlib import Path
import struct
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "portable"))
import chunks  # noqa: E402


def reject(action, *args):
    try:
        action(*args)
    except ValueError:
        return
    raise AssertionError("Expected invalid mesh pack to be rejected")


def model():
    # A coarse proxy too big to share a 64 KiB network block and a second
    # proxy that fits. Exercise the directory, not the vertex decoder.
    nodes = [(chunks.NONE, chunks.NONE)] * 7
    nodes[2], nodes[5], nodes[6] = (0, 1), (3, 4), (2, 5)
    data = [bytes([i]) * n for i, n in enumerate([1300, 2000, 70000, 1400, 1300, 65536, 81000])]
    directory = bytearray()
    start = chunks.HEADER.size + len(nodes) * chunks.ENTRY.size
    for (a, b), payload in zip(nodes, data):
        directory.extend(chunks.ENTRY.pack(0, 1, 2, 3, 4, a, b, start, len(payload), 3, 1, 0,
                                           chunks.checksum(payload)))
        start += len(payload)
    header = chunks.HEADER.pack(b"TVG1", 7, 4, start, chunks.checksum(directory))
    return bytes(header + directory + b"".join(data)), data


def pack():
    output = BytesIO()
    with mesh.open("rb") as src:
        chunks.encode(work, src, output)
    return output.getvalue()


with tempfile.TemporaryDirectory(prefix="tenon-blocks-") as folder:
    root = Path(folder)
    project, work, out = root / "project", root / "work", root / "out"
    for p in project, work, out:
        p.mkdir()
    assert not chunks.requested(project)
    manifest = project / "tenon.stream"
    for text in ("a.tvg", "assets/../a.tvg", "assets/a.glb", "assets//b.tvg",
                 "assets/x.tvg\nassets/x.tvg", "assets/a\\b.tvg"):
        manifest.write_text(text)
        reject(chunks.requested, project)
    manifest.write_text("# Streaming\nassets/石 像.tvg\n")
    assert chunks.requested(project) == {"assets/石 像.tvg"}

    mesh = project / "sample.tvg"
    source, payloads = model()
    for malformed in (source[:19], source[:-1], b"bad!" + source[4:],
                      source[:-1] + b"x", source[:20] + b"!" + source[21:]):
        mesh.write_bytes(malformed)
        reject(pack)
    mesh.write_bytes(source)
    data = pack()
    assert data[:4] == b"TPS1" and data == pack()
    start = chunks.HEADER.size + 7 * chunks.ENTRY.size
    assert data[start:start + len(payloads[-1])] == payloads[-1]
    offsets = struct.unpack_from("<6I", data, start + len(payloads[-1]))
    start += len(payloads[-1]) + 6 * 4
    assert data[start:start+70000] == payloads[2]
    keys = data[start+70000:]
    assert len(keys) == 64
    for i in (0, 1, 3, 4, 5):
        block, pos = divmod(offsets[i], chunks.BLOCK)
        name = keys[block*32:(block+1)*32].hex() + ".tpg"
        assert (work / "pages" / name).read_bytes()[pos:pos+len(payloads[i])] == payloads[i]
    chunks.finish(work, out, project)
    (out / "pages" / "other.txt").write_text("not a release asset")
    chunks.deliver(out, root / "release")
    assert len(list(chunks.files(root / "release"))) == 2
    assert not (root / "release/pages/other.txt").exists()
    bad = next(chunks.files(out))
    bad.write_bytes(b"x")
    reject(chunks.deliver, out, root / "broken")
    bad.unlink()
    bad.symlink_to(manifest)
    reject(chunks.deliver, out, root / "linked")
    (out / "pages/index.txt").write_text("../sample.tvg\n")
    reject(chunks.deliver, out, root / "unsafe")
