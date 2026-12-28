import {$, bytes} from "./results.js";

export function connectPackDialog(request, refresh) {
    const dialog = $("#pack"), close = $("#pack-close"), note = $("#pack-note"), action = $("#pack-apply");
    const outgoing = $("#pack-out"), incoming = $("#pack-in"), list = $("#pack-items"), clear = $("#pack-clear");
    const sources = $("#pack-sources"), prefix = $("#pack-prefix");
    const file = $("#pack-file"), check = $("#pack-check"), filter = $("#pack-filter"), changes = $("#pack-changes");
    const selected = new Set();
    let names = [], restoring = false, busy = false, revision = "";

    function controls(lock = false) {
        busy = lock;
        for (const button of [incoming, outgoing, close, filter, file, sources, prefix]) button.disabled = lock;
        list.inert = lock;
        list.classList.toggle("inactive", lock);
        clear.disabled = lock || !selected.size;
        check.disabled = lock || !file.files.length;
        action.disabled = lock || (restoring ? !revision : !selected.size);
    }

    function feedback(message = "", error = false) {
        note.textContent = message;
        note.classList.toggle("failed", error);
    }

    function totals(found) {
        $("#pack-count").textContent = "已选 " + selected.size + " / 256  ·  共匹配 " + found + " 项";
        controls();
    }

    function render() {
        const query = filter.value.trim().toLowerCase();
        const visible = names.filter(name => name.toLowerCase().includes(query));
        const rows = document.createDocumentFragment();
        for (const name of visible.slice(0, 256)) {
            const label = document.createElement("label"), box = document.createElement("input");
            Object.assign(box, {type: "checkbox", checked: selected.has(name), value: name});
            box.onchange = () => {
                feedback();
                if (box.checked && selected.size >= 256) {
                    box.checked = false;
                    feedback("最多选择 256 个入口，自动加入的引用文件另计。", true);
                }
                if (box.checked) selected.add(name);
                else selected.delete(name);
                totals(visible.length);
            };
            label.append(box, name);
            rows.append(label);
        }
        if (!visible.length || visible.length > 256) {
            const tip = document.createElement("p");
            tip.textContent = !names.length ? "当前项目还没有可导出的资源" :
                visible.length ? "仅显示前 256 项，请输入更多字符筛选。" : "没有匹配的文件";
            rows.append(tip);
        }
        list.replaceChildren(rows);
        list.scrollTop = 0;
        totals(visible.length);
    }

    async function mode(restore) {
        restoring = restore;
        revision = "";
        file.value = filter.value = prefix.value = "";
        sources.checked = false;
        $("#pack-name").textContent = "也可将文件拖到这里";
        selected.clear();
        outgoing.setAttribute("aria-pressed", !restore);
        incoming.setAttribute("aria-pressed", restore);
        $("#pack-create").hidden = restore;
        $("#pack-restore").hidden = check.hidden = !restore;
        action.textContent = restore ? "确认导入" : "导出 ZIP";
        changes.hidden = true;
        feedback();
        controls();
        if (restore) return;
        names = [];
        list.replaceChildren();
        $("#pack-count").textContent = "正在读取项目…";
        controls(true);
        try {
            names = await request("/packs/items");
        } catch (error) {
            feedback(error.message, true);
        }
        render();
    }

    async function post(path, body, headers) {
        const response = await fetch("/packs/" + path, {method: "POST", body, headers});
        if (!response.ok) throw Error((await response.json()).error || "资源包操作失败");
        return response;
    }

    async function download() {
        const data = JSON.stringify({roots: [...selected], sources: sources.checked});
        const response = await post("export", data, {"Content-Type": "application/json"});
        const blob = await response.blob();
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = $("#title").textContent + (sources.checked ? "-Sources.zip" : "-Assets.zip");
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        feedback("资源包已生成，文件大小 " + bytes(blob.size) + "。");
    }

    async function upload(preview) {
        const headers = {"Content-Type": "application/zip"};
        if (prefix.value) {
            if (!/^[A-Za-z_][A-Za-z0-9_]{0,95}$/.test(prefix.value))
                throw Error("前缀请使用英文字母、数字或下划线，首位不能是数字。");
            headers["X-Tenon-Namespace"] = prefix.value;
        }
        if (!preview) headers["X-Tenon-Revision"] = revision;
        revision = "";
        changes.hidden = true;
        const response = await post(preview ? "preview" : "import", file.files[0], headers);
        const result = await response.json();
        const rows = document.createDocumentFragment();
        for (const [key, text] of [["update", "更新"], ["add", "新增"], ["reuse", "复用"]]) {
            for (const name of result[key]) {
                const row = document.createElement("li"), label = document.createElement("em");
                label.className = key;
                label.textContent = text;
                row.append(label, name);
                rows.append(row);
            }
        }
        for (const rule of result.rules ?? []) {
            const row = document.createElement("li"), label = document.createElement("em");
            label.className = "update";
            label.textContent = "规则";
            row.append(label, rule.tool + " · " + rule.source + " → " + rule.output);
            rows.append(row);
        }
        changes.replaceChildren(rows);
        changes.hidden = false;
        changes.scrollTop = 0;
        const different = result.add.length || result.update.length;
        if (preview && different) revision = result.revision;
        const intro = !preview ? "导入完成" : different ? "预览" : "已全部存在，无需导入";
        const verified = result.rules?.length ? " · 已复核 " + result.rules.length + " 条规则" : "";
        feedback(intro + verified + " · 新增 " + result.add.length + " 项（" + bytes(result.size) + "），复用 " +
            result.reuse.length + " 项，更新 " + result.update.length + " 份清单。");
        if (!preview) await refresh();
    }

    async function run(preview) {
        if (busy || (preview ? check : action).disabled) return;
        controls(true);
        feedback(!restoring ? "正在收集引用文件…" : preview ? "正在核对依赖和文件差异…" : "正在导入…");
        try {
            if (restoring) await upload(preview);
            else await download();
        } catch (error) {
            feedback(error.message, true);
        } finally {
            controls();
        }
    }

    $("#pack-open").onclick = () => {
        mode(false);
        dialog.showModal();
    };
    dialog.oncancel = event => { if (busy) event.preventDefault(); };
    close.onclick = () => dialog.close();
    incoming.onclick = () => { if (!restoring) mode(true); };
    outgoing.onclick = () => { if (restoring) mode(false); };
    clear.onclick = () => { feedback(); selected.clear(); render(); };
    filter.oninput = render;
    file.onchange = () => {
        $("#pack-name").textContent = file.files[0]?.name || "也可将文件拖到这里";
        revision = "";
        changes.hidden = true;
        feedback();
        controls();
        if (file.files.length) run(true);
    };
    prefix.oninput = () => {
        revision = "";
        changes.hidden = true;
        feedback(file.files.length ? "前缀已变更，请重新预览。" : "");
        controls();
    };
    check.onclick = () => run(true);
    action.onclick = () => run(false);
}
