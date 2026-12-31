"""Verify changes and recovery under both cache policies, independent of the build machine."""
from unittest.mock import patch


def verify(run, cli, src, env):
    """Start with the local cache, then verify a clean room shared store against the same bytes."""
    with patch.dict(env, TENON_SHARED_CACHE="", TENON_CACHE_READ_ONLY="0"):
        resolve(run, cli, src, env)


def resolve(run, cli, src, env):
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
    def damage():
        for path in [cache / "bid-release.bin", cache / "asyncify.bin"]:
            data = path.read_bytes()
            path.write_bytes(data[:-128])

    # A first rebuild must reject both truncated records and populate a fresh shared store.
    env["TENON_SHARED_CACHE"] = str(src.parent / "repair-cache")
    damage()
    log = build()
    assert "cached" not in log and game.read_bytes() == first, log
    # With a verified second copy available the same damage must be repaired without recompiling.
    damage()
    env["TENON_CACHE_READ_ONLY"] = "1"
    log = build()
    for name in ("bid-release", "asyncify"):
        assert f"cached {name} (shared)" in log, log
    assert game.read_bytes() == first
    env["TENON_SHARED_CACHE"] = ""
    log = build()
    assert log.count("Tenon  cached ") == 2 and "(shared)" not in log and game.read_bytes() == first, log


def verify_bridge(run, cli, sdk):
    interface = sdk / "share/tenon/portable/src/gpu.h"
    original = interface.read_bytes()
    try:
        interface.write_bytes(original + b"\n// stale bridge\n")
        log = run(cli, "doctor", "--target", "linux-live", "--json", ok=False)
        assert "SDL player layout mismatch" in log, log
    finally:
        interface.write_bytes(original)
