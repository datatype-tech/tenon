"""Keep the unshared player portable. A project may opt into a second worker build."""
import os
from pathlib import Path

from cache import cached, signature, content
from wasm_limits import check_signatures


def optimization(release, preview):
    """Keep editor builds quick and honor only known Binaryen levels for normal exports."""
    if preview:
        return "-O1"
    value = os.environ.get("TENON_WEB_OPT_LEVEL", "2" if release else "1")
    if value not in ("1", "2"):
        raise ValueError("TENON_WEB_OPT_LEVEL must be 1 or 2")
    return "-O" + value


def workers(project):
    file = project / "tenon.workers"
    if file.is_symlink() or (file.exists() and not file.is_file()):
        raise ValueError("tenon.workers must be a local file")
    value = os.environ.get("TENON_WEB_WORKERS")
    if value is None:
        value = file.read_text().strip() if file.exists() else "1"
    if value == "auto":
        return 8
    if value not in tuple(str(k) for k in range(1, 9)):
        raise ValueError("tenon.workers must contain auto or 1 to 8")
    return int(value)


def workers_code(compiler):
    """Vectorize paired ray bounds only in the optional multi-worker module."""
    return {compiler.src / "photo_cast.c": ("-msimd128", "-fno-vectorize", "-fno-slp-vectorize")}


def link(compiler, work, out, inputs, check, output):
    wasi = compiler.sysroot / "lib/wasm32-wasi"
    rt = Path(output([compiler.cc[0], "--print-resource-dir"])) / "lib/wasi/libclang_rt.builtins-wasm32.a"
    cmd = [compiler.ld, "--fatal-warnings", "--no-entry", "--export=__main_void", "-z", "stack-size=4194304",
           "--gc-sections", *inputs, wasi / "libm.a", wasi / "libc.a", rt]
    imports = "tenon.next,tenon.rows" + (",tenon.suspendLine" if compiler.debug else "")
    opt = ["--enable-bulk-memory", "--enable-sign-ext", "--enable-mutable-globals",
           "--asyncify", "--pass-arg=asyncify-imports@" + imports, compiler.web_opt]

    def variant(label, flags, opts, name):
        sync = work / (label + ".wasm")
        check([*cmd, *flags, "-o", sync], work)

        def key():
            result = signature(compiler.opt, opts)
            result.update(content(sync))
            return result.digest()
        # Keep the development and release results side by side even without a shared cache.
        suffix = compiler.preview or ("-o1" if compiler.web_opt == "-O1" else "")
        cached(compiler.cache, label + suffix, work, out / name, key,
               lambda: check([compiler.opt, sync, *opts, "-o", out / name], work))
        check_signatures(out / name)
        return sync.stat().st_size

    size = variant("asyncify", [], opt, "game.wasm")
    if compiler.threads == 1:
        return
    # Reserve the packed data plus the stack, globals and initial heap. The
    # constructor on the page and the link step must use the very same limits.
    pages = (size + compiler.bundle_bytes + 65535) // 65536 + 384
    if pages >= 32768:
        raise ValueError("shared WebAssembly game exceeds the 2 GiB memory limit")
    # Bid and WASI objects are single-owner, without the atomics feature tag.
    # Only the explicit non-allocating ray kernels are entered by workers.
    # Keep LLD's atomic, once-only passive data initializer and validate the
    # resulting threaded module with Binaryen.
    # WASI reactor startup calls C constructors only on the owner. Command
    # wrappers could otherwise run filesystem initializers on every worker
    # export when an asset reader brings in stdio.
    flags = [wasi / "crt1-reactor.o", "--export=_initialize", "--shared-memory", "--import-memory", "--export-memory", "--export=__stack_pointer",
             "--no-check-features", "--extra-features=atomics,bulk-memory", "--max-memory=2147483648",
             f"--initial-memory={pages * 65536}"]
    options = ["--enable-threads", *opt]
    alternate = getattr(compiler, "worker_files", {})
    if alternate:
        cmd = [alternate.get(item, item) for item in cmd]
        options.append("--enable-simd")
    variant("shared", flags, options, "game.parallel.wasm")
    compiler.pages = pages


def stamp(compiler, out):
    if compiler.threads > 1:
        page = out / "index.html"
        text = page.read_text()
        head = '<meta name="tenon-workers" content="' + str(compiler.threads) + ',' + str(compiler.pages) + '">'
        page.write_text(text.replace("<title>", head + "\n<title>", 1))
        if head not in page.read_text():
            import re
            text, n = re.subn(r"(?i)</head\s*>", head + "\n</head>", text, count=1)
            if not n:
                raise ValueError("tenon.web.html needs a head for worker metadata")
            page.write_text(text)


def discard_stale(out, destination):
    name = "game.parallel.wasm"
    old = destination / name
    if old.is_symlink():
        raise ValueError("refusing a linked worker player")
    if old.is_file() and not (out / name).exists():
        old.unlink()
