"""Export a self-contained inspection page with the same Bid solver as the game."""
import argparse
from base64 import b64encode
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
SDK = HERE.parents[1]


def tool(name, default):
    path = shutil.which(os.getenv(name, default))
    if not path:
        raise ValueError(f"missing {default} (or set {name})")
    return Path(path).absolute()


def runtime(bid, engine):
    if "TENON_BID_RUNTIME" in os.environ:
        return Path(os.environ["TENON_BID_RUNTIME"]).resolve(strict=True)
    paths = SDK / "portable/bidrt", bid.resolve().parent.parent / "runtime"
    config = engine.resolve().parents[1] / "tenon.portable"
    if config.is_file():
        paths = *paths, *(Path(row) for row in config.read_text().splitlines()[2:3])
    for path in paths:
        if (path / "runtime.h").is_file() and (path / "core.c").is_file():
            return path
    raise ValueError("missing Bid runtime sources. Set TENON_BID_RUNTIME")


def solver(engine):
    bid = tool("BID", "bid")
    cc, ld = tool("TENON_WASM_CC", "clang-18"), tool("TENON_WASM_LD", "wasm-ld-18")
    sysroot = Path(os.getenv("TENON_WASI_SYSROOT", "/usr")).resolve()
    lib = sysroot / "lib/wasm32-wasi"
    rt = runtime(bid, engine)
    builtins = subprocess.check_output([cc, "--print-resource-dir"], text=True).strip()
    with tempfile.TemporaryDirectory(prefix="tenon-route-") as tmp:
        def build(*args):
            subprocess.run(args, cwd=tmp, check=True, timeout=120, stdout=subprocess.DEVNULL)
        build(bid, "obj", "--root", SDK, HERE / "solve.bid", "--target", "wasm32-wasi", "--num64", "-O2",
              "-o", "solve.o")
        build(cc, "--target=wasm32-wasi", f"--sysroot={sysroot}", "-O2", "-std=gnu17", "-ffunction-sections",
              "-fdata-sections", "-ffp-contract=off", "-Dbid_alloc=port_arena_alloc", f"-I{rt}", f"-ffile-prefix-map={rt}=bidrt",
              "-c", *(rt / (file + ".c") for file in ("core","collections","text","math")), HERE / "host.c")
        build(ld, "--fatal-warnings", "--no-entry", "--strip-all", "--export=__main_void", "--gc-sections",
              "--max-memory=536870912", "-z", "stack-size=4194304", "solve.o", "core.o", "collections.o",
              "text.o", "math.o", "host.o", lib / "libm.a", lib / "libc.a",
              Path(builtins) / "lib/wasi/libclang_rt.builtins-wasm32.a", "-o", "inspect.wasm")
        return b64encode((Path(tmp) / "inspect.wasm").read_bytes()).decode("ascii")


def read(name):
    return (HERE / name).read_text("utf8")


def code():
    return "\n".join(read(name + ".js") for name in ("model", "language", "projection", "map", "inspector", "obstacles", "volumes", "editor"))


def panel():
    """Package the inspector as a CSP-safe ES module. Only SDK markup goes into HTML."""
    html = read("index.html").split("<body>", 1)[1].split("<script", 1)[0]
    html = html.replace("增删连接会写入导出的网格", "增删连接会更新当前文档")
    style = (read("layout.css").replace(":root", ":host").replace("body {", ".body {")
             .replace("@media (max-width:", "@container (max-width:")
             .replace("dvh", "cqh").replace("svh", "cqh").replace("vw", "cqw"))
    style += read("embedded.css")
    content = json.dumps('<style>' + style + '</style><div class="body">' + html + '</div>')
    return ("export function mount(workspacePanel) {\n"
            "workspacePanel.root.innerHTML=" + content + ";\n" + code() +
            "\nreturn () => { observer.disconnect(); cancelAnimationFrame(frame); };\n}\n")


def main():
    parser = argparse.ArgumentParser(prog="tenon navmesh", description=__doc__)
    parser.add_argument("engine", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("mesh", type=Path)
    parser.add_argument("--route", type=Path, help="set initial query from a JSON file")
    parser.add_argument("-o", "--output", type=Path, required=True)
    args = parser.parse_args()
    engine, mesh, route, output = args.engine, args.mesh, args.route, args.output
    if (mesh.suffix != ".tnav" or output.suffix.lower() != ".html" or output.is_symlink() or
            output.resolve() in (p.resolve() for p in [mesh, route] if p)):
        parser.error("choose a .tnav mesh and a separate .html output")
    flags = ["--query", route] if route else ["--check"]
    subprocess.run([engine, "navmesh", mesh, *flags], check=True, stdout=subprocess.DEVNULL, timeout=120)
    payload = dict(title=mesh.name, mesh=json.loads(mesh.read_bytes()),
                   query=json.loads(route.read_bytes()) if route else None, wasm=solver(engine),
                   worker=read("worker.js"))
    data = json.dumps(payload, separators=(",", ":"), ensure_ascii=True, allow_nan=False).replace("<", "\\u003c")
    script = code()
    digest = b64encode(sha256(script.encode()).digest()).decode("ascii")
    page = read("index.html").replace("{{HASH}}", digest).replace("{{CSS}}", read("layout.css"))
    page = page.replace("{{CODE}}", script).replace("{{PAYLOAD}}", data)
    output.write_bytes(page.encode("utf-8"))
    print("Tenon | offline navigation inspector |", output)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.SubprocessError, RecursionError) as exc:
        sys.exit(f"Tenon: {exc}")
