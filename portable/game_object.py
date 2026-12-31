"""Compile a game object. Only a Web source-debug session requests LLVM frame probes."""
from pathlib import Path
import re

from cache import bid_key, cached, checked_directory, content, signature


FUNCTION = re.compile(rb'^define [^\n]*?(@(?:"[^"]+"|[-.$\w]+))\([^\n]*\{\n(.*?)^}', re.M | re.S)
RETURN = re.compile(rb'^  ret ', re.M)
HOOKS = b'\ndeclare void @tenon_debug_push()\ndeclare void @tenon_debug_pop()\n'


def track_frames(source):
    """Bracket the actual invocations containing a statement probe before LLVM optimizes them.

    The exit hook runs after evaluating the return expression, including all nested calls.
    LLVM keeps control flow, early returns and closures intact. Asyncify runs later, so a
    rewind skips the entry hook and an unwind skips the exit hook.
    """
    helpers = {m[1] for m in FUNCTION.finditer(source) if b'call i32 @tenon_debug_stop(' in m[2]}
    if len(helpers) != 1 or b'@tenon_debug_push(' in source or b'@tenon_debug_pop(' in source:
        raise ValueError("Incompatible Bid debugger entry points")
    probe = b'call i64 ' + helpers.pop() + b'('
    tracked = 0

    def bracket(match):
        nonlocal tracked
        raw = match[0]
        if probe not in match[2]:
            return raw
        if not match[2].startswith(b'entry:\n'):
            raise ValueError("Unrecognized Bid debug function entry")
        tracked += 1
        raw = raw.replace(b'\nentry:\n', b'\nentry:\n  call void @tenon_debug_push()\n', 1)
        return RETURN.sub(b'  call void @tenon_debug_pop()\n  ret ', raw)

    result = FUNCTION.sub(bracket, source)
    if not tracked:
        raise ValueError("No compiled Bid statement sites. Select a referenced game file")
    return result + HOOKS


def compile_game(compiler, work, project, release, check, output):
    checked_directory(compiler.cache.parent.parent, compiler.cache.name)
    flags = ["--target", compiler.abi, "--num64", "-O2" if release else "-O1"]
    debug = compiler.debug
    if debug:
        flags[-1] = "-O0"
    obj = work / "game.o"

    def key():
        base = bid_key(compiler.bid, flags, project)
        if not debug:
            return base
        fingerprint = signature(compiler.cc[0], compiler.cc[1:])
        fingerprint.update(base)
        fingerprint.update(content(Path(__file__)))
        return fingerprint.digest()

    def build():
        if not debug:
            return check([compiler.bid, "obj", project, *flags, "-o", "game.o"], work)
        ir = work / "probes.ll"
        check([compiler.bid, "ir", project, *flags, "-o", ir], work)
        ir.write_bytes(track_frames(ir.read_bytes()))
        check([*compiler.cc, "-O1", "-c", ir, "-o", obj], work)

    cached(compiler.cache, "bid-release" if release else "bid-dev" + compiler.preview,
           work, obj, key, build)
    symbols = output([compiler.nm, "-u", obj])
    return {line.split()[-1] for line in symbols.splitlines() if line.strip()}
