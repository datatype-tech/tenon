import {$} from "./results.js";

export function connectMoveDialog(request, refresh) {
    const dialog = $("#move"), form = $("#move-form"), source = $("#move-source");
    const target = $("#move-dest"), code = $("#move-code"), preview = $("#move-check");
    const apply = $("#move-confirm"), list = $("#move-files"), note = $("#move-note");
    let busy = false, revision = null;

    function lock(working) {
        busy = working;
        for (const field of [source, target, code, $("#move-close")]) field.disabled = working;
        preview.disabled = working || !source.value || !target.value || source.value === target.value;
        apply.disabled = working || !revision;
    }

    function reset(message = "") {
        revision = null;
        list.replaceChildren();
        list.hidden = true;
        note.textContent = message;
        note.classList.remove("failed");
        lock(false);
    }

    function fail(error) {
        reset(error.message);
        note.classList.add("failed");
    }

    function select() {
        target.value = source.value;
        reset(source.value ? "" : "项目还没有可移动的资源。");
    }

    function fill(names, selected = "") {
        const folders = new Set();
        for (const path of names) {
            const parts = path.split("/");
            while (parts.length > 2) {
                parts.pop();
                folders.add(parts.join("/"));
            }
        }
        source.replaceChildren();
        for (const [label, paths, suffix] of [["文件", names, ""], ["文件夹", [...folders].sort(), "/"]]) {
            if (!paths.length) continue;
            const group = document.createElement("optgroup");
            group.label = label;
            for (const path of paths) group.appendChild(new Option(path + suffix, path));
            source.appendChild(group);
        }
        if (selected) source.value = selected;
        select();
    }

    async function run(check) {
        if (busy || (!check && !revision)) return;
        const data = {source: source.value, destination: target.value, preview: check,
                      literals: code.checked, revision};
        lock(true);
        note.textContent = check ? "正在核对项目引用…" : "正在应用改动…";
        try {
            const result = await request("/move", data);
            if (check) {
                list.replaceChildren();
                for (const name of result.files) {
                    const row = document.createElement("li");
                    row.textContent = name;
                    list.appendChild(row);
                }
                list.hidden = false;
                const moved = result.directory ? "目录内 " + result.moved + " 个文件 · " : "";
                note.textContent = moved + result.references + " 个引用文件 · " + result.literals +
                    " 处脚本路径 · 即将写入 " + result.files.length + " 个文件";
                revision = result.revision;
                lock(false);
            } else {
                const done = "已移动到 " + result.destination;
                try {
                    const [names] = await Promise.all([request("/resources"), refresh()]);
                    fill(names, result.destination);
                    reset(done);
                } catch (error) {
                    source.replaceChildren();
                    fail(new Error(done + " · 请刷新项目，" + error.message));
                }
            }
        } catch (error) { fail(error); }
    }

    $("#move-open").onclick = async () => {
        source.replaceChildren();
        target.value = "";
        code.checked = false;
        reset("正在读取资源…");
        lock(true);
        dialog.showModal();
        try {
            fill(await request("/resources"));
            source.focus();
        } catch (error) { fail(error); }
    };
    source.onchange = select;
    target.oninput = code.onchange = () => reset();
    form.onsubmit = event => { event.preventDefault(); run(true); };
    apply.onclick = () => run(false);
    $("#move-close").onclick = () => dialog.close();
    dialog.oncancel = event => { if (busy) event.preventDefault(); };
}
