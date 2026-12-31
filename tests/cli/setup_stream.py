"""Check bounded setup assembly, byte compatibility and interrupted source replacement."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from random import Random
import stat
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tools/setup"))
from audit import inspect_payload
import build
import payload
from streaming import BUFFER, Member

HOST = b"Tenon test program\0PK\x03\x04" * 100
DATA = Random(581).randbytes(BUFFER * 2 + 93)


def reference(assets, manifest):
    """Match the original separate ZIP, including local header offsets and executable modes."""
    memory = BytesIO()
    with ZipFile(memory, "w", ZIP_DEFLATED, compresslevel=6) as archive:
        for key, data, mode in assets:
            info = ZipInfo(key)
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | mode) << 16
            archive.writestr(info, data, ZIP_DEFLATED, compresslevel=6)
        archive.writestr(ZipInfo("release.json"), manifest, ZIP_DEFLATED)
    return HOST + memory.getvalue()


def exercise(root):
    editor = root / "desktop.zip"
    with ZipFile(editor, "w", ZIP_DEFLATED) as archive:
        archive.writestr("editor.exe", DATA)
    game = root / "game"
    game.write_bytes(DATA)
    game.chmod(0o755)
    outputs = [
        ("games", "Games/子午庭/game", game),
        ("editor", "Editor/editor.exe", Member(editor, "editor.exe")),
        ("engine", "Notes", b""),
    ]
    assets = [(outputs[0][1], DATA, 0o755), (outputs[1][1], DATA, 0o644), ("Notes", b"", 0o644)]
    output = root / "Tenon.run"
    args = SimpleNamespace(platform="linux", output=output)
    with patch.object(payload, "components", return_value=outputs):
        with patch.object(Path, "read_bytes", side_effect=AssertionError("whole file read")):
            plan = payload.Payload(args)
            output.write_bytes(HOST)
            plan.append(output)
        assert output.read_bytes() == reference(assets, plan.data)
        assert plan.digest == sha256(plan.data).hexdigest()
        with ZipFile(output) as bundle:
            assert bundle.testzip() is None
            assert inspect_payload(bundle)[1]["sharedPrograms"] == 0
            assert bundle.read("release.json") == plan.data
            for row in json.loads(plan.data)["files"]:
                data = bundle.read(row["path"])
                assert len(data) == row["bytes"] and sha256(data).hexdigest() == row["sha256"]
        before = output.read_bytes()
        checksum = output.with_name(output.name + ".sha256")
        checksum.write_bytes(b"preserve")

        def compile_host(work, platform, digest, helpers=None):
            assert helpers is None
            host = work / "program"
            host.write_bytes(HOST)
            if digest != "arcade":
                assert digest == plan.digest
                game.write_bytes(DATA[::-1])
            return host

        with patch.object(build, "compile_host", compile_host):
            try:
                build.build(args)
            except ValueError as error:
                assert "Component changed" in str(error)
            else:
                raise AssertionError("Changed input accepted")
        assert not list(root.glob(".tenon-setup-*"))
        assert output.read_bytes() == before and checksum.read_bytes() == b"preserve"


def sharing(root):
    """Moving an embedded asset by a few bytes should not require another compressed copy."""
    one, two = root / "linux-player", root / "windows-player"
    one.write_bytes(b"one" + DATA)
    two.write_bytes(b"another offset" + DATA + b"end")
    outputs = [
        ("games", "Games/熔核/game", one),
        ("games", "Games/子午庭/game", two),
        ("engine", "Engine/Tool", b"tool"),
    ]
    args = SimpleNamespace(platform="linux")
    target = root / "packed.run"
    with patch.object(payload, "components", return_value=outputs):
        with patch.object(Path, "read_bytes", side_effect=AssertionError("whole file read")):
            plan = payload.Payload(args)
            target.write_bytes(HOST)
            plan.append(target)
            args.flat_games = True
            flat = payload.Payload(args)
        assert plan.records == flat.records
        assert "gameBlocks" not in json.loads(flat.data)
        assert plan.data != flat.data
        with ZipFile(target) as archive:
            doc, report = inspect_payload(archive)
            assert report["sharedPrograms"] == 2 and report["blocks"] < report["references"]
            storage = doc["gameBlocks"]
            assert set(storage) == {entry[1] for entry in outputs[:2]}
            all_blocks = [key for group in storage.values() for key in group]
            assert len(set(all_blocks)) < len(all_blocks)
            names = {"game-blocks/" + key for key in all_blocks}
            assert set(archive.namelist()) == names | {"Engine/Tool", "release.json"}
            for name in names:
                part = archive.read(name)
                assert 0 < len(part) <= 128 << 10
                assert sha256(part).hexdigest() == name.split("/")[-1]
            for _, key, file in outputs[:2]:
                rebuilt = b"".join(archive.read("game-blocks/" + block) for block in storage[key])
                assert rebuilt == file.read_bytes()
        assert target.stat().st_size < len(DATA)*1.25

        # Even a block already seen in the first game must be checked against the second input.
        with two.open("r+b") as file:
            file.seek(BUFFER)
            b = file.read(1)
            file.seek(BUFFER)
            file.write(bytes([b[0] ^ 1]))
        try:
            target.write_bytes(HOST)
            plan.append(target)
        except ValueError as error:
            assert "Component changed" in str(error)
        else:
            raise AssertionError("Accepted stale shared game input")

    # A pair of unrelated programs should use the cheaper original ZIP layout.
    two.write_bytes(Random(1780).randbytes(len(DATA)))
    with patch.object(payload, "components", return_value=outputs):
        args.flat_games = False
        unshared = payload.Payload(args)
        assert not unshared.blocks.files and "gameBlocks" not in json.loads(unshared.data)


def boundaries():
    """Verify the final partial marker, uniform binaries, short reads and exact buffer multiples."""
    from game_blocks import ANCHOR, MAXIMUM, MINIMUM, segments

    class Short(BytesIO):
        def read(self, size):
            return super().read(min(size, 7123))

    marker = b"\x5a\x08"
    assert ANCHOR.fullmatch(marker)
    for data in (b"", DATA, bytes(BUFFER), marker*BUFFER, bytes(MINIMUM)+marker,
                 DATA[:BUFFER-1] + marker + DATA, DATA[:MAXIMUM+1]):
        blocks = list(segments(BytesIO(data)))
        assert all(MINIMUM <= len(b) <= MAXIMUM for b in blocks[:-1])
        assert all(0 < len(b) <= MAXIMUM for b in blocks)
        assert blocks == list(segments(Short(data)))
        assert b"".join(blocks) == data


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        exercise(Path(tmp))
        sharing(Path(tmp))
        boundaries()
    print("Verified self-extracting ZIP byte layout and source replacement protection")
