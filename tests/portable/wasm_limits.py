"""Reproduce a wide by-value signature, with padded offsets and custom data before the type table."""
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "portable"))
from toolchain import Compiler  # noqa: E402
from wasm import link, optimization  # noqa: E402
from wasm_limits import check_signatures, HEADER  # noqa: E402


with patch.dict(os.environ, {}, clear=True):
    assert optimization(False, "") == "-O1"
    assert optimization(True, "") == "-O2"
    for choice in ("1", "2"):
        os.environ["TENON_WEB_OPT_LEVEL"] = choice
        assert optimization(True, "") == optimization(False, "") == "-O" + choice
        for mode in ("-scene", "-debug", "-preview"):
            assert optimization(False, mode) == "-O1"
    for bad in ("", "-O3", "zero", "02", "1 2", "2\n"):
        os.environ["TENON_WEB_OPT_LEVEL"] = bad
        try:
            optimization(True, "")
        except ValueError as error:
            assert "TENON_WEB_OPT_LEVEL" in str(error)
        else:
            raise AssertionError(bad)


def compile_variants():
    """The static editor invokes Compiler.game directly without the project build driver."""
    stage = Compiler.__new__(Compiler)
    stage.target, stage.preview = "web", ""
    with patch("toolchain.compile_game", return_value="symbols"), patch.dict(os.environ, {}, clear=True):
        for release, mode, expected in ((True, "", "-O2"), (False, "", "-O1"),
                                        (True, "-scene", "-O1"), (False, "-debug", "-O1")):
            stage.preview = mode
            assert stage.game(None, None, release) == "symbols"
            assert stage.web_opt == expected
        stage.target = "windows"
        os.environ["TENON_WEB_OPT_LEVEL"] = "unused"
        assert stage.game(None, None, True) == "symbols"


compile_variants()


def count(n):
    return bytes([n]) if n < 128 else bytes([(n & 127) + 128]) + count(n >> 7)


def module(inputs=1, outputs=0):
    table = b"\2\x60" + count(inputs) + b"\x7f" * inputs + count(outputs) + b"\x7e" * outputs
    table += b"\x60\2\x70\x6f\1\x7c"
    return HEADER + b"\0\x83\0\2hi\1" + count(len(table)) + table


def reject(data, message=""):
    player.write_bytes(data)
    try:
        check_signatures(player)
    except ValueError as e:
        assert message in str(e), e
        return
    raise AssertionError("unexpected admission of an invalid player")


def cache_variants(root):
    """Exercise the real key computation, cache and safety checks with tiny linked fixtures."""
    cache, out = root / "cache", root / "web"
    cache.mkdir()
    out.mkdir()
    tool = Path(sys.executable)
    stage = SimpleNamespace(cache=cache, bundle_bytes=0, cc=["cc"], ld="ld", opt=tool,
                            threads=2, preview="", sysroot=root, debug=False)
    calls = []
    scalar, packet = root / "scalar.o", root / "simd.o"
    stage.worker_files = {scalar: packet}

    def invoke(args, cwd):
        assert cwd == root
        if args[0] == stage.ld:
            shared = "--shared-memory" in args
            assert (packet in args) == shared
            assert (scalar in args) != shared
            args[-1].write_bytes(b"parallel" if shared else b"serial")
        else:
            level = "-O1" if "-O1" in args else "-O2"
            assert ("--enable-simd" in args) == ("--enable-threads" in args)
            calls.append((level, "--enable-threads" in args))
            args[-1].write_bytes(module(1 if level == "-O1" else 2, int(calls[-1][1])))

    for level in ("-O1", "-O2", "-O1", "-O2"):
        stage.web_opt = level
        link(stage, root, out, [scalar], invoke, lambda _: str(root))
        for i, name in enumerate(("game.wasm", "game.parallel.wasm")):
            assert (out / name).read_bytes() == module(int(level[-1]), i)
            (out / name).unlink()
    assert calls == [("-O1", False), ("-O1", True), ("-O2", False), ("-O2", True)]


with TemporaryDirectory(prefix="tenon-abi-") as tmp:
    with patch.dict(os.environ, {}, clear=True):
        cache_variants(Path(tmp))
    player = Path(tmp) / "game.parallel.wasm"
    for valid in (module(), module(1000), module(1000, 1000), module(0, 0)):
        player.write_bytes(valid)
        check_signatures(player)
    reject(module(1096), "1096 parameters")
    reject(module(1001), "1001 parameters")
    reject(module(0, 1001), "1001 returns")
    reject(module()[:-1], "Truncated")
    reject(module()[:-1] + b"\x60", "value type")
    reject(HEADER + b"\1\4\1\x60\1\x7f", "count")
    reject(HEADER + b"\1\2\0\0", "section")
    reject(HEADER + b"\1\x80\x80\x80\x80\x10", "length")
    reject(HEADER + b"\0\x80", "length")
    reject(HEADER + b"\2\0", "No function")
    reject(b"\0asm", "Invalid")
print("WebAssembly argument and return limits verified")
