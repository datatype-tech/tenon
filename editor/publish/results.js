export const $ = selector => document.querySelector(selector);
export const targets = {
    preview: "编辑器试玩", all: "全平台", web: "Web", windows: "Windows", linux: "Linux", "linux-live": "Linux 轻量版", "linux-arm64": "Linux ARM64",
    patch: "差分更新", debug: "帧调试", video: "视频", check: "项目检查", doctor: "环境检查", imports: "资产导入"
};
const stages = {
    unpack: "校验历史包", delta: "生成差分", verify: "重建验证",
    prepare: "准备", imports: "更新依赖", all: "检查编译器", video: "检查编码器", check: "检查源码",
    diagnose: "编译与帧捕获", compile: "编译", render: "编译与渲染", pack: "封装", hash: "计算校验值", cancel: "正在取消"
};
const outcomes = {done: "已完成", error: "失败", cancelled: "已取消"};
let releases = [];
let lastJob = "";

export function bytes(value) {
    const units = ["B", "KB", "MB", "GB", "TB"];
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; ++unit; }
    return `${value.toFixed(unit && value < 100 ? 1 : 0)} ${units[unit]}`;
}

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function describe(name, target) {
    if (target === "patch") return name.endsWith(".tnp") ?
        ["差分更新", "已验证 · TNP"] : ["更新清单", "基础版本与目标 · JSON"];
    if (target === "debug") {
        if (name.endsWith(".html")) return ["帧检查器", "交互报告 · HTML", "检查"];
        if (name.endsWith(".png")) return ["最终画面", "截帧 · PNG", "查看"];
        if (name.endsWith(".tnr")) return ["演示输入", "回放 · TNR"];
        if (name.endsWith(".json")) return ["性能轨迹", "Perfetto · JSON"];
    }
    if (name.endsWith(".html")) return ["单文件网页", "离线 HTML", "试玩"];
    if (name.endsWith("-web.zip")) return ["Web", "静态站点 · ZIP"];
    if (name.endsWith(".zip")) return ["Windows", "x86-64 · ZIP"];
    if (name.endsWith("-linux-arm64.tar.gz")) return ["Linux 轻量版", "ARM64 · TAR.GZ"];
    if (name.endsWith(".tar.gz")) {
        return [name.endsWith("-linux-live-x86_64.tar.gz") ? "Linux 轻量版" : "Linux", "x86-64 · TAR.GZ"];
    }
    return name.endsWith(".mp4") ? ["MP4", "H.264 · AAC", "播放"] : ["WebM", "VP9 · Opus", "播放"];
}

function product(folder, file, target) {
    const url = folder + encodeURIComponent(file.name);
    const [title, detail, preview] = describe(file.name, target);
    const row = element("div", "", "artifact row");
    const description = element("div", "", "description");
    description.title = file.name + "\nSHA-256 " + file.sha256;
    description.append(element("strong", title), element("small", `${detail} · ${bytes(file.bytes)}`));
    row.append(description);
    if (preview) {
        const link = element("a", preview, "preview");
        Object.assign(link, {href: url + "?preview", rel: "noopener", target: "_blank"});
        row.append(link);
    }
    const download = element("a", "", "download");
    Object.assign(download, {href: url, download: file.name, title: "下载 " + file.name});
    download.setAttribute("aria-label", download.title);
    download.innerHTML = '<svg aria-hidden="true"><use href="#arrow"/></svg>';
    row.append(download);
    return row;
}

function files() {
    const record = releases[$("#history").selectedIndex];
    if (!record) return;
    const folder = `/files/${record.id}/`;
    const order = [".html", ".png", ".json", ".tnr", "-web.zip", ".zip", ".tar.gz"];
    const index = item => order.findIndex(ext => item.name.endsWith(ext));
    const list = [...record.files].sort((a, b) => index(a) - index(b));
    $("#files").replaceChildren(...list.map(file => product(folder, file, record.target)));
    $("#checksum").href = folder + "SHA256SUMS.txt";
    $("#manifest").href = folder + "release.json";
}
$("#history").onchange = files;

function library(items) {
    if (releases.map(i => i.id).join() === items.map(i => i.id).join()) return;
    releases = items;
    $("#empty").hidden = !!items.length;
    $(".links").hidden = $("#history").hidden = !items.length;
    $("#history").replaceChildren(...items.map(item => {
        const option = new Option(`${item.created.slice(5, 16)} · ${targets[item.target]}`, item.id);
        option.title = item.created + " · " + item.id;
        return option;
    }));
    files();
}

function diagnostic(tool) {
    const line = element("div", "", "row");
    line.title = tool.compiler || "";
    line.append(element("span", targets[tool.target]),
        element("span", tool.ok ? tool.format : tool.error, "detail"),
        element("span", tool.ok ? "就绪" : "不可用", tool.ok ? "ok" : "fail"));
    return line;
}

export function display({job, tools, releases}) {
    library(releases);
    const active = job.state === "working";
    for (const button of ["#build-now", "#check", "#doctor", "#reimport"]) $(button).disabled = active;
    $("#process").hidden = job.state === "idle";
    if (job.state === "idle") return;
    $("#process").dataset.state = job.state;
    $("#cancel").hidden = $("#progress").hidden = !active;
    $("#cancel").disabled = job.stage === "cancel";
    $("#elapsed").textContent = `${job.seconds.toFixed(1)} s`;
    let phase = active ? stages[job.stage] : outcomes[job.state];
    const render = active && job.stage === "render" && job.current > 0;
    $("#progress").classList.toggle("known", render);
    if (render) {
        const percent = Math.min(100, job.current * 100 / job.total);
        $("#progress").style.setProperty("--done", percent + "%");
        phase = (percent < 100 ? "渲染 " : "封装 ") + job.current + " / " + job.total;
    }
    $("#status").textContent = `${targets[job.target]} · ${phase}`;
    $("#tools").hidden = job.target !== "doctor" || !tools.length;
    if (!$("#tools").hidden) $("#tools").replaceChildren(...tools.map(diagnostic));
    if (lastJob !== job.id + job.state) {
        if (lastJob.slice(0, job.id.length) !== job.id || job.state === "error")
            $("#record").open = job.state === "error";
        lastJob = job.id + job.state;
    }
    const log = $("#log");
    const follow = log.scrollTop + log.clientHeight >= log.scrollHeight - 10;
    if (log.textContent !== job.log) log.textContent = job.log;
    if (follow) log.scrollTop = log.scrollHeight;
}
