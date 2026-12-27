"""Check that local target caching cannot preserve stale game data."""


def verify(run, cli, src):
    game = src / "build/web/game.wasm"
    cache = src / "build/.tenon-objects/web"
    code = src / "game.bid"
    original = code.read_bytes()
    first = game.read_bytes()

    def build():
        return run(cli, "build", src, "--release", "--target", "web")

    log = build()
    assert "cached bid-release" in log and "cached asyncify" in log and game.read_bytes() == first, log
    # No change to code. Embedded assets and the final wasm must still update.
    asset = src / "assets" / "extra.txt"
    asset.write_text("Tenon cache probe 76810")
    log = build()
    assert "cached bid-release" in log and "cached asyncify" not in log, log
    assert asset.read_bytes() in game.read_bytes() and game.read_bytes() != first
    asset.unlink()
    code.write_bytes(original.replace(b"First light", b"Probe 5311"))
    log = build()
    assert "cached bid-release" not in log and b"Probe 5311" in game.read_bytes(), log
    code.write_bytes(original)
    build()
    assert game.read_bytes() == first
    for path in [cache / "bid-release.bin", cache / "asyncify.bin"]:
        data = path.read_bytes()
        path.write_bytes(data[:-128])
    log = build()
    assert "cached" not in log and game.read_bytes() == first, log


def verify_bridge(run, cli, sdk):
    interface = sdk / "share/tenon/portable/src/gpu.h"
    original = interface.read_bytes()
    try:
        interface.write_bytes(original + b"\n// stale bridge\n")
        log = run(cli, "doctor", "--target", "linux-live", "--json", ok=False)
        assert "SDL player layout mismatch" in log, log
    finally:
        interface.write_bytes(original)
