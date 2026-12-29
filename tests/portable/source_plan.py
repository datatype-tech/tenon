"""A source breakpoint is a typed data record, never a code fragment."""
import hashlib
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "portable"))
from debug_source import instrument

source = 'var main()=>{\n    var x="🌿";\n    print(x);\n    return 0;\n}\n'.encode()
name = "main.bid"
digest = hashlib.sha256(source).hexdigest()
positions = [source.index(b"var x"), source.index(b"print"), source.index(b"return")]
files = [[name, digest, positions]]
stops = [[2, False, 2, [["x", "string"]]]]


def check(selection=files, points=stops, ok=False):
    with TemporaryDirectory(prefix="tenon-bid-probe-") as folder:
        root = Path(folder).resolve()
        (root / ".tenon/sdk/engine/debug").mkdir(parents=True)
        path = root / name
        path.write_bytes(b"\xef\xbb\xbf" + source.replace(b"\n", b"\r\n"))
        try:
            result = instrument(root, {"files": selection, "stops": points})
        except ValueError:
            if ok:
                raise
            return
        assert ok, (selection, points)
        assert result == [[2, False, 2]]
        generated = path.read_bytes()
        assert generated.count(b"\n") == source.count(b"\n")
        assert generated.count(b".stop(") == 3
        assert b'.text("x",x);' in generated.splitlines()[2]
        assert b'.stop(2);}print(x);' in generated


check(ok=True)
check([[name, "stale", positions]])
check([["../main.bid", digest, positions]])
check([[".tenon/sdk/engine/debug/source_probe.bid", digest, positions]])
check([[name, digest, [positions[1], positions[0]]]])
check(files + files)
check([[name, digest, [source.index("🌿".encode()) + 1]]])
check([[name, digest, [True]]])
check([[name, digest, [len(source)]]])
check(points=[[4, False, 0, []]])
check(points=stops + stops)
check(points=[[1, True, -1, []]])
check(points=[[1, True, 0, [["x", "method"]]]])
for invalid in ("x[0]", "x.reset()", "foo..name", "bar.", "x+1", "x/* hidden */", 'x"'):
    check(points=[[2, False, 0, [[invalid, "integer"]]]])
