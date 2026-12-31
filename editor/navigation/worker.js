"use strict";
let solver;
const encoder = new TextEncoder(), decoder = new TextDecoder();

function run(data) {
    const navText = (zh, en) => data.language === "en" ? en : zh;
    if (!solver) {
        const bytes = Uint8Array.from(atob(data.wasm), x => x.charCodeAt(0));
        solver = new WebAssembly.Module(bytes);
    }
    /** Each request owns its arena. Dropping this instance releases every
     * temporary route and JSON allocation, including those on a failed query. */
    const out = [], errors = [];
    const emit = (channel, offset, size) => {
        const text = decoder.decode(new Uint8Array(wasm.memory.buffer, offset, size));
        (channel === 1 ? out : errors).push(text);
    };
    const wasi = {
        fd_close: () => 8, fd_seek: () => 8, fd_write: () => 8,
        proc_exit: code => { throw Error(navText("WASI 退出码 ", "WASI exit code ") + code); }
    };
    const wasm = new WebAssembly.Instance(solver, {tenon: {emit}, wasi_snapshot_preview1: wasi}).exports;
    for (const [slot, value] of [data.mesh, data.query].entries()) {
        const raw = slot === 0 && data.query.bake;
        const bytes = encoder.encode(raw ? value : JSON.stringify(value));
        const offset = wasm.input(slot, bytes.length);
        if (!offset) throw Error(navText("输入过大或内存不足", "Input too large or out of memory"));
        new Uint8Array(wasm.memory.buffer, offset, bytes.length).set(bytes);
    }
    if (wasm.__main_void() !== 0) throw Error(errors.join("").trim() || navText("导航查询失败", "Navigation query failed"));
    return JSON.parse(out.join(""));
}

self.onmessage = ({data}) => {
    try {
        self.postMessage({result: run(data), id: data.id});
    } catch (error) {
        self.postMessage({error: error.message, id: data.id});
    }
};
