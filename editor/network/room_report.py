"""Read local multiplayer history into a portable HTML or JSON report."""
import argparse
from html import escape
import json
from pathlib import Path
import sqlite3

from network.room_archive import report


def page(data):
    def elapsed(ticks):
        return "—" if ticks is None else f"{ticks / data['rate']:.2f} 秒"

    totals = data["totals"]
    stats = (("对局", totals["rounds"]), ("加入人次", totals["joins"]), ("同时在线峰值", totals["peak"]),
             ("信标达成", totals["wins"]), ("最短用时", elapsed(totals["best"])), ("有效标记", totals["tags"]))
    badges = "".join(f"<div>{key}<b>{value}</b></div>" for key, value in stats)
    reasons = {"shutdown": "服务关闭", "left": "全部退出", "expired": "超时离开"}
    rows = []
    for item in data["rows"]:
        values = (item["id"], item["opened"].replace("T", " ").removesuffix("+00:00"),
                  item["pool"] or "指定房间", item["mode"], item["joins"],
                  f"{item['peak']} / {item['seats']}", elapsed(item["ticks"]),
                  elapsed(item["linked"]), item["tags"], reasons.get(item["reason"], "—"))
        cells = "".join(f"<td>{escape(str(value))}</td>" for value in values)
        rows.append(f"<tr>{cells}</tr>")
    if not rows:
        rows.append('<tr><td colspan="10">此范围内还没有已结束的对局。</td></tr>')
    mode = escape(data["pool"] or "全部队列")
    return f"""<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tenon · 对局记录</title>
<style>
* {{box-sizing:border-box}}
body {{margin:4vw auto;padding:0 4vw;max-width:1320px;background:#101a22;color:#dce7ec;
font:14px/1.6 system-ui,sans-serif;font-variant-numeric:tabular-nums}}
header {{color:#80dbc3;letter-spacing:.14em}}
h1 {{font-weight:540;font-size:32px;margin:.4em 0 .8em}}
section {{display:grid;grid-template-columns:repeat(auto-fit,minmax(134px,1fr));gap:10px}}
section div {{background:#192933;color:#98b8c8;padding:13px 17px;border-radius:10px}}
b {{display:block;font-size:22px;font-weight:550;color:#e8faff}}
main {{overflow:auto}}
table {{width:100%;white-space:nowrap;border-spacing:0}}
th,td {{padding:12px;text-align:left;border-bottom:1px solid #2f4551}}
th {{font-weight:500;color:#91d7ce}}
tr:hover {{background:#1a2a33}}
p {{margin-top:28px;color:#a7bfcc}}
</style>
<header>TENON / {mode}</header>
<h1>对局记录</h1>
<section>{badges}</section>
<p>汇总涵盖筛选范围内的全部已结束对局。下表按结束顺序显示最近 {len(data['rows'])} 局。</p>
<main><table>
<thead><tr><th>局号</th><th>开始时间 UTC</th><th>队列</th><th>规则</th><th>加入</th>
<th>峰值 / 上限</th><th>时长</th><th>信标达成</th><th>标记</th><th>结束原因</th></tr></thead>
<tbody>{''.join(rows)}</tbody></table></main>
</html>
"""


def main(argv):
    cli = argparse.ArgumentParser(prog="tenon room history", description=__doc__)
    cli.add_argument("file", type=Path)
    cli.add_argument("--limit", type=int, default=50)
    cli.add_argument("--pool", help="show a single matchmaking pool")
    group = cli.add_mutually_exclusive_group()
    group.add_argument("--json", action="store_true")
    group.add_argument("-o", "--output", type=Path, help="write a new offline HTML report")
    args = cli.parse_args(argv)
    if not 1 <= args.limit <= 1000:
        cli.error("--limit must be in 1..1000")
    try:
        data = report(args.file, args.limit, args.pool)
        if args.output:
            with args.output.open("x", encoding="utf-8") as out:
                out.write(page(data))
        elif args.json:
            print(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
        else:
            summary = data["totals"]
            print(f"{summary['rounds']} rounds · {summary['wins']} linked · {summary['tags']} tags")
            for item in data["rows"]:
                print(item["id"], item["opened"], item["pool"] or "named", item["mode"], item["reason"])
    except (OSError, sqlite3.Error, ValueError) as error:
        cli.error(str(error))
