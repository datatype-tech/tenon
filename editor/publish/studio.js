import {connectPackDialog} from "./packs.js";
import {connectMoveDialog} from "./move.js";
import {$, bytes, display} from "./results.js";

const descriptions = {
    all: "构建 Web、Windows 和 Linux。附带离线单文件网页，Linux 包含完整版与轻量版。",
    web: "生成可直接打开的离线 HTML 和静态托管用 ZIP，支持 WebGPU 光追、触屏控制与调试工具。",
    windows: "生成 Windows x86-64 免安装 ZIP，解压后运行 game.exe。",
    linux: "生成带有光追渲染器的 Linux x86-64 压缩包。解压后运行 bin/game。",
    "linux-live": "生成使用 SDL3 和 Vulkan 或 CPU 光追的 Linux x86-64 压缩包，解压后运行 game。",
    "linux-arm64": "生成适用于 ARM64 主机的 Linux 轻量版，解压后运行 game。需配置 TENON_ARM64_BUILD。",
    debug: "运行已保存的游戏，捕获末帧、场景树和整段性能轨迹。调试结果含内部信息，请单独保留。",
    video: "使用固定步长录制演示或输入回放，有游戏混音时输出立体声音轨。需要 FFmpeg。"
};
const build = $("#build");
let job = {};
let timer, generation = 0;

function report(message = "") {
    $("#feedback").hidden = !message;
    $("#feedback").textContent = message;
}

async function request(path, data) {
    const response = await fetch(path, data ? {
        method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data)
    } : {});
    const result = await response.json();
    if (!response.ok) throw Error(result.error || `请求失败 (${response.status})`);
    return result;
}

async function update(path = "/state", data) {
    const current = ++generation;
    clearTimeout(timer);
    if (data) {
        report();
        for (const id of ["#build-now", "#check", "#doctor", "#reimport", "#cancel"]) $(id).disabled = true;
    }
    try {
        const state = await request(path, data);
        if (current !== generation) return;
        if (job.state === "working" && state.job.state !== "working") metadata(false);
        job = state.job;
        display(state);
    } catch (error) {
        if (current === generation) report(error.message);
    } finally {
        if (current === generation)
            timer = setTimeout(() => update(), job.state === "working" || data ? 450 : 4000);
    }
}

function settings() {
    const values = Object.fromEntries(new FormData(build));
    const target = values.target;
    if (target !== "video" && target !== "debug") return {target: target === "linux" ? values.linux : target};
    for (const key of ["frames", "width", "fps", "tape", "shutter"]) values[key] = Number(values[key]);
    values.hud = "hud" in values;
    return values;
}

const frames = {video: "150", debug: "6"};
let mode;
function configure() {
    const selected = build.elements.namedItem("target").value;
    if (selected !== mode) {
        if (Object.hasOwn(frames, mode)) frames[mode] = build.elements.frames.value;
        if (Object.hasOwn(frames, selected)) build.elements.frames.value = frames[selected];
        mode = selected;
    }
    $("#linux").disabled = $("#linux").hidden = selected !== "linux";
    $("#movie").disabled = $("#movie").hidden = !Object.hasOwn(frames, selected);
    $("#container").hidden = build.elements.format.disabled = selected === "debug";
    const options = settings();
    $("#summary").textContent = descriptions[options.target];
    const actions = {video: "渲染视频", debug: "捕获帧报告"};
    $("#build-now span").textContent = actions[selected] || "开始构建";
    if (selected === "debug") {
        const input = options.tape < 0 ? " · 录制演示输入" : "";
        $("#duration").textContent = "最后一帧的交互报告 · PNG · 性能轨迹" + input;
    } else if (selected === "video") {
        const time = (options.frames / options.fps).toFixed(2);
        const hint = options.quality === "photo" ? "。逐帧光追耗时较长，建议先试渲染少量帧。" : "";
        $("#duration").textContent = `时长 ${time} 秒 · 48 kHz 立体声${hint}`;
    }
}

function refresh() {
    report();
    const cover = $("#cover");
    cover.hidden = true;
    cover.onload = () => { cover.hidden = false; };
    cover.onerror = () => report("关卡预览失败，请检查场景和资源文件。");
    cover.src = `/cover/${$("#level").value}.png?${Date.now()}`;
}

async function edit() {
    report();
    $("#edit").disabled = true;
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
        const {url} = await request("/edit", {level: Number($("#level").value)});
        if (tab && !tab.closed) tab.location.replace(url);
        else {
            report("编辑器已启动。");
            const link = document.createElement("a");
            Object.assign(link, {href: url, rel: "noopener", target: "_blank", textContent: "打开编辑器"});
            $("#feedback").append(link);
        }
    } catch (error) {
        tab?.close();
        report(error.message);
    } finally {
        $("#edit").disabled = false;
    }
}

async function metadata(initial) {
    try {
        const project = await request("/project");
        $("#reimport").hidden = !project.imports;
        $("#assets").textContent = `${project.assets} 个资源  ·  ${bytes(project.bytes)}`;
        $("#disk").textContent = `可用空间 ${bytes(project.free)}`;
        if (!initial) {
            const selected = $("#level").selectedOptions[0]?.text;
            $("#level").replaceChildren();
            project.levels.forEach((key, i) => $("#level").add(new Option(key.slice(7), i, false, key.slice(7)===selected)));
            $("#scenes").hidden = !project.levels.length;
            if (project.levels.length) refresh();
            return;
        }
        document.title = project.title + " · Tenon 发布工作台";
        $("#version").textContent = project.version;
        $("#title").textContent = project.title;
        project.takes.forEach((key, i) => build.elements.tape.add(new Option(key.slice(6), i)));
        if (project.levels.length) {
            project.levels.forEach((key, i) => $("#level").add(new Option(key.slice(7), i)));
            $("#scenes").hidden = false;
            refresh();
        }
    } catch (error) {
        report(error.message);
    }
}

connectMoveDialog(request, () => metadata(false));
connectPackDialog(request, () => metadata(false));
build.oninput = configure;
build.onsubmit = event => {
    event.preventDefault();
    update("/run", settings());
};
$("#reimport").onclick = () => update("/run", {target: "imports"});
$("#check").onclick = () => {
    const {target} = settings();
    update("/run", {target: "check", platform: Object.hasOwn(frames, target) ? "linux" : target});
};
$("#doctor").onclick = () => update("/run", {target: "doctor"});
$("#cancel").onclick = () => update("/cancel", {id: job.id});
$("#level").onchange = $("#refresh").onclick = refresh;
$("#edit").onclick = edit;
configure();
metadata(true);
update();
