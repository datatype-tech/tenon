"""Bring OS networking into a player only when a game uses an endpoint."""


def network(compiler, work, objects, symbols, check):
    if not any(s.startswith("tenon_network_") for s in symbols):
        return []
    kind = compiler.target
    src = compiler.sdk / "portable/net"
    sources = ["client", {"linux": "http_linux", "windows": "http_win", "web": "http_web"}[kind]]
    if kind != "web":
        sources.append("worker")
    flags, libs = [], {"linux": ["-lcurl"], "windows": ["-lwinhttp"], "web": []}[kind]
    if compiler.abi == "linux-arm64":
        import arm64
        flags, libs = arm64.network()
    for name in sources:
        obj = work / ("net_" + name + ".o")
        check(compiler.cc + compiler.common + flags + ["-c", src / (name + ".c"), "-o", obj], work)
        objects.append(obj)
    return libs
