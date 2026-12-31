"""Verify both standalone and referenced particle and terrain assets in strict mode."""
import subprocess


def validate(app, root, graph):
    for item in graph["nodes"]:
        name = item["id"]
        terrain = name.endswith(".terrain.json")
        if item["missing"] or not name.startswith("assets/") or not (terrain or item["kind"] == "tnfx"):
            continue
        try:
            if item["size"] > 1 << 20:
                raise ValueError("资产超过 1 MiB")
            result = subprocess.run([app, "terrain" if terrain else "effects", root / name], capture_output=True,
                                    text=True, errors="replace", timeout=30)
            if result.returncode == 0:
                continue
            message = (result.stderr or result.stdout).strip()[-480:] or "资产采样失败"
        except (OSError, subprocess.TimeoutExpired, ValueError) as error:
            message = str(error)
        graph["issues"].append(dict(file=name, line=1, level="error", detail=message))
