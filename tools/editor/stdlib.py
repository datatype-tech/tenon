"""Generate the IDE's offline API index from a local checkout of Bid. No compiler changes."""
import argparse
from pathlib import Path
import re
import subprocess

GUIDE = Path(__file__).resolve().parents[2] / "guides/bid-api.md"
SPECIAL = {"std": ["result(expr) → {value, ok, error}"],
           "std.math": [f"{name} → double" for name in ("pi", "PI", "e", "E")],
           "std.io": ["printf(str, ...) → void"],
           "std.native": ["call(symbol, signature, ...) → 按签名返回"]}


def reference(checkout):
    docs = (checkout / "docs/api.md").read_text("utf-8")
    license_text = (checkout / "LICENSE").read_text("utf-8").rstrip()
    if not license_text.startswith("MIT License"):
        raise ValueError("请先核对文档许可")
    revision = subprocess.check_output(["git", "-C", checkout, "rev-parse", "HEAD"], text=True).strip()
    subprocess.run(["git", "-C", checkout, "diff", "--quiet", "HEAD", "--", "docs/api.md", "LICENSE"], check=True)
    sections = {}
    total = 0
    for line in docs.splitlines():
        heading = re.match(r"^## (std(?:\.\w+)?) · (.+)$", line)
        if heading:
            name, title = heading.groups()
            sections[name] = (title, list(SPECIAL.get(name, [])))
        if line.startswith("| `"):
            signature, result = re.fullmatch(r"\| `(.+)` \| `(.+)` \|", line).groups()
            sections[name][1].append(signature + " → " + result)
            total += 1
    if not set(SPECIAL) <= sections.keys() or total != 196:
        raise ValueError("标准库表已变化，请检查编译器特殊调用和编辑器测试")
    url = "https://github.com/datatype-tech/bid/blob/" + revision + "/docs/api.md"
    lines = ["# Bid 标准库速查", "", "在脚本里输入 `import(\"std.math\").` 查看补全，按 F12 查看签名。",
             "箭头左边是参数类型，右边是返回类型。Bid 调用时只写值。列表包含重载、常量及编译器提供的特殊调用。",
             "", f"由 [Bid 0.5.0 标准库函数签名表]({url}) 整理。平台相关接口以 Linux 运行时为准。",
             "各导出目标的可用能力还取决于运行库和宿主。", ""]
    common = lines[1:]
    lines.extend(["[数学、文件、线程、网络和原生接口](bid-platform.md)", ""])
    second = ["# Bid 数学和系统接口", *common, "[基础类型、字符串、JSON 和集合](bid-api.md)", ""]
    pages = {GUIDE: lines, GUIDE.with_name("bid-platform.md"): second}
    page = lines
    for mod, (title, entries) in sections.items():
        if mod == "std.math":
            page = second
        page.extend([f"## {mod} · {title}", "", "```text", *entries, "```", ""])
    for page in pages.values():
        page.extend(["## 文档许可", "", "```text", license_text, "```", ""])
    return {path: "\n".join(content) for path, content in pages.items()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bid", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for path, text in reference(args.bid).items():
        if args.check:
            if path.read_text("utf-8") != text:
                raise SystemExit(f"Bid 速查表需要更新 {path.name}")
        else:
            path.write_text(text, encoding="utf-8")
