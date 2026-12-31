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


def check(selection=files, points=stops, ok=False, condition=None):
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
        editing = len(points[0][3][0]) == 3 and points[0][3][0][2]
        expected = [2, False, 2]
        if condition is not None or editing:
            expected.append(condition)
        if editing:
            expected.append([["x", "string"]])
        assert result == [expected]
        generated = path.read_bytes()
        assert generated.count(b"\n") == source.count(b"\n")
        assert generated.count(b".stop(") == 3
        assert b'.text("x",x);' in generated.splitlines()[2]
        if editing:
            assert b'.stop(2)==2)' in generated and b'.pending(0)' in generated
            assert b'x=import("tenon.engine.debug.source_probe").string_value(0);' in generated
        else:
            assert b'.stop(2);}print(x);' in generated


check(ok=True)
check(points=[[*stops[0], None]], ok=True)
for access in (False, True):
    variables = [["x", "string", access]]
    check(points=[[2, False, 2, variables]], ok=True)
    target = ["x", "string", "==", "🌿"]
    check(points=[[2, False, 2, variables, target]], ok=True, condition=target)
for access in (None, [], 1, 0, "true", "x()"):
    check(points=[[2, False, 2, [["x", "string", access]]]])
check(points=[[2, False, 2, [["x", "string", True], ["x", "string"]]]])
check(points=[[2, False, 2, [["x", "string", True, False]]]])
for condition in (["x", "string", "==", "🌿"], ["x", "string", "!=", ""]):
    check(points=[[*stops[0], condition]], ok=True, condition=condition)
for bad in ([], ["y", "string", "==", ""], ["x", "string", ">=", "a"],
            ["x", "integer", "==", "0"], ["x", "string", "==", "x" * 257]):
    check(points=[[*stops[0], bad]])
for kind, literal in (("integer", 0), ("integer", "9223372036854775808"),
                      ("integer", "-9223372036854775809"), ("bool", 1),
                      ("number", float("nan")), ("number", 10**400)):
    check(points=[[2, False, 2, [["x", kind]], ["x", kind, "==", literal]]])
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
