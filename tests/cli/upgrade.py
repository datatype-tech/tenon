"""The public SDK version, old local package view, and deliberate upgrade must agree."""
import os
import shutil
import subprocess

from common import EXE, ROOT, check


def run(*args, fail=False):
    done = subprocess.run(args, capture_output=True, text=True, timeout=60)
    output = done.stdout + done.stderr
    assert (done.returncode == 0) != fail, (args, output)
    return output


def upgrade(root):
    version = (ROOT / "bid.mod").read_text().split()[2]
    assert run(EXE, "--version") == f"Tenon {version}\n"
    game = root / "Old 项目"
    run(EXE, "init", game)
    bid = os.getenv("BID") or "bid"
    code = game / "main.bid"
    source = code.read_bytes()
    external = root / "other package"
    external.mkdir()
    (external / "bid.mod").write_text("package mylib 1.5.4\n")
    (external / "prices.bid").write_text("var coin() => 5;\n")
    code.write_bytes(source.replace(b'var main() =>', b'var main() => import("mylib.prices").coin()!=5 ? 1 : play();\nvar play() =>'))
    path = game / "bid.mod"
    body = ("# 留下这条注释\r\npackage game 4.5.1\r\n"
            "require mylib 1.5.4 ../other package\r\n  require   tenon\t0.1.0  .tenon/sdk \r\n").encode()
    path.write_bytes(body)
    link = game / ".tenon/sdk"
    link.unlink()
    assert "compatibility" in run(EXE, "check", game)
    run(bid, "check", game)
    assert path.read_bytes() == body
    previous = link.readlink()
    run(EXE, "upgrade", game, "--dry-run")
    assert link.readlink() == previous and path.read_bytes() == body
    assert not list(link.parent.glob("bid.mod-*"))
    saved = code.read_bytes()
    code.write_text("var main( =")
    run(EXE, "upgrade", game, fail=True)
    assert path.read_bytes() == body and link.readlink() == previous
    code.write_bytes(saved)
    run(EXE, "upgrade", game)
    backup, = link.parent.glob("bid.mod-*")
    assert backup.read_bytes() == body
    assert path.read_bytes() == body.replace(b"0.1.0", version.encode())
    assert code.read_bytes() == saved
    assert (link / "bid.mod").read_bytes() == (ROOT / "bid.mod").read_bytes()
    run(bid, "check", game)
    assert "already" in run(EXE, "upgrade", game)
    assert list(link.parent.glob("bid.mod-*")) == [backup]
    for invalid in (b"9.8.7", b"0.1.0 another/path"):
        bad = body.replace(b"0.1.0", invalid)
        path.write_bytes(bad)
        run(EXE, "upgrade", game, fail=True)
        assert path.read_bytes() == bad
    path.write_bytes(body)
    shutil.rmtree(game / ".tenon")
    (game / ".tenon").symlink_to(external, target_is_directory=True)
    run(EXE, "upgrade", game, fail=True)
    run(EXE, "check", game, fail=True)
    assert not (external / "sdk").exists()
    assert path.read_bytes() == body


check({"upgrade": upgrade})
