"""Self-contained crash report. Only escaped text and local CSS are embedded."""
from html import escape

STYLE = """
:root{color-scheme:dark;--bg:#141619;--panel:#1c1f24;--rule:#343941;--text:#edf1f5;
--dim:#a6b1bf;--warm:#ff987f;--mint:#70dec2;--code:ui-monospace,Consolas,monospace}
*{box-sizing:border-box}
body{background:var(--bg);color:var(--text);margin:0;font:14px/1.6 system-ui,sans-serif}
main{max-width:1100px;margin:auto;padding:42px 30px}
header{display:flex;align-items:center;gap:12px;font-weight:650}
i{width:17px;height:21px;background:var(--warm);clip-path:polygon(0 0,100% 0,100% 100%,65% 100%,65% 36%,0 75%)}
header span{letter-spacing:2px}
small,footer{color:var(--dim);font-size:12px}
h1{font-weight:600;font-size:clamp(24px,5vw,36px);margin:28px 0 5px}
p{color:var(--dim);margin:0 0 28px}
.stats{display:flex;flex-wrap:wrap;gap:16px 38px;border-block:1px solid var(--rule);padding:15px 0}
.stats b{font:600 23px var(--code);margin-right:9px}
section{margin:30px 0;border:1px solid var(--rule);border-radius:10px;background:var(--panel);overflow:hidden}
h2,summary{display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px;padding:15px 19px;margin:0}
h2{line-height:1.45;font-size:16px;font-weight:550}
em{color:var(--warm);background:#492d29;font:600 13px var(--code);padding:5px 8px;border-radius:5px}
h2 strong{font-weight:500;color:var(--mint);margin-left:auto}
summary{cursor:pointer;border-top:1px solid var(--rule);font-size:13px}
summary:hover,summary:focus-visible{background:#252a31}
summary:before{content:'›';font-size:18px;color:var(--dim)}
details[open]>summary:before{transform:rotate(90deg)}
summary small{margin-left:auto}
ol{list-style:none;padding:0 16px 15px;margin:0}
li{border-top:1px solid var(--rule);display:grid;align-items:baseline;gap:3px 10px;
grid-template-columns:30px minmax(0,1fr) minmax(0,1.5fr);padding:10px 6px}
code,li small{font:12px/1.6 var(--code)}
li span{font-weight:600}
li small{grid-column:2/-1}
li.current{background:#18332e;color:var(--mint);border-radius:4px}
li.current small{color:#99c7c2}
code,li,summary,h2{overflow-wrap:anywhere}
footer{margin-top:34px}
@media(max-width:650px){
main{padding:24px 14px}.stats{gap:10px 18px}.stats b{font-size:19px}
li{grid-template-columns:24px minmax(0,1fr)}li span{grid-column:2}
h2,summary{padding:13px}ol{padding:0 8px 10px}
h2 strong,summary small{margin-left:0}
summary{display:grid;grid-template-columns:16px minmax(0,1fr);gap:3px 6px}
summary small{grid-column:2}summary:before{text-align:center}
}
"""


def title(frame):
    if frame["function"]:
        return escape(frame["function"])
    return escape(frame["module"]) + " + " + frame["address"]


def item(index, frame, focus):
    name = escape(frame["module"])
    where = escape(frame["source"] or "")
    key = escape(frame["buildId"])
    location = " · " + where if where else ""
    style = ' class="current"' if focus else ""
    label = escape(frame["function"] or "未解析")
    return (f"<li{style}><code>{index:02}</code><code>{name} {frame['address']}</code>"
            f"<span>{label}{location}</span><small>Build ID {key}</small></li>")


def details(report, opened):
    label = escape(report["file"])
    resolved = f"{report['resolved']} / {len(report['frames'])} 已解析"
    note = "" if report["complete"] else " · 记录中断"
    entries = "".join(item(i, f, i == report["focus"]) for i, f in enumerate(report["frames"]))
    show = " open" if opened else ""
    return (f"<details{show}><summary><span>{label}</span><small>{report['arch']} · {resolved}{note}</small>"
            f"</summary><ol>{entries}</ol></details>")


def page(data):
    reports = data["reports"]
    groups = data["groups"]
    resolved = sum(bool(r["frames"][r["focus"]]["function"]) for r in reports)
    body = []
    for group in groups:
        report = reports[group[0]]
        name = title(report["frames"][report["focus"]])
        body.append(f"<section><h2><em>{report['signal']}</em>{name}<strong>{len(group)} 次</strong></h2>")
        for i, index in enumerate(group):
            body.append(details(reports[index], i == 0))
        body.append("</section>")
    return f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
<title>Tenon · 崩溃报告</title><style>{STYLE}</style></head>
<body><main><header><i></i><span>TENON</span><small>Linux 诊断</small></header>
<h1>崩溃报告</h1><p>按信号、架构和首个应用栈帧的构建 ID 与位置分组。点击记录查看完整调用栈。</p>
<div class="stats"><span><b>{len(reports)}</b>份记录</span><span><b>{len(groups)}</b>组位置</span>
<span><b>{resolved}</b>份已定位函数</span></div>
{''.join(body)}
<footer>高亮首个应用或引擎栈帧，没有此类栈帧时显示最顶层。请结合完整调用栈判断原因。
位置是模块内的链接地址。使用匹配的私有符号重新生成报告可补全函数名和行号。</footer>
</main></body></html>"""
