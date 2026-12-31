"use strict";
/** Offline pages own a Wasm worker. The editor mounts the same diagram
 * in a shadow root and supplies its player backend and document history. */
const studio = typeof workspacePanel === "undefined" ? null : workspacePanel;
const owner = studio?.root || document;
const $ = id => owner.getElementById(id);
const {mesh, title, query: preset, worker: script, wasm} = studio?.data ?? JSON.parse($("data").textContent);
const faces = mesh.faces;
const vertices = mesh.points.map(p => p.length === 3 ? p : [p[0],0,p[1]]);
const nodes = faces.map(ids => {
    const p = [0,0,0];
    for (const id of ids) for (let i=0; i<3; i++) p[i] += vertices[id][i] / ids.length;
    return p;
});
const floorAt = (id, x, z) => {
    const ids = faces[id], a = vertices[ids[0]], b = vertices[ids[1]], c = vertices[ids[2]];
    const bx = b[0]-a[0], bz = b[2]-a[2], cx = c[0]-a[0], cz = c[2]-a[2], det = bx*cz-bz*cx;
    const u = ((x-a[0])*cz - (z-a[2])*cx)/det, v = ((z-a[2])*bx - (x-a[0])*bz)/det;
    return [x, a[1] + u*(b[1]-a[1]) + v*(c[1]-a[1]), z];
};
const links = () => mesh.links || [];
const weight = i => mesh.costs ? mesh.costs[i] : 1;
const xyz = a => a.length === 3 ? [...a] : [a[0],0,a[1]];
const entry = links()[0];
const walkable = nodes.filter((_, i) => weight(i) > 0);
const first = entry ? floorAt(entry.from,...entry.start) : (walkable[0] || nodes[0]);
const last = entry ? floorAt(entry.to,...entry.end) : (walkable.at(-1) || nodes.at(-1));
let query = {width:.8, snap:.25, disabled:[], ...preset, start:xyz(preset?.start ?? first), end:xyz(preset?.end ?? last)};
let result = null, mode = "start", revision = 0, active = false, sent = false;
const undo = [];
const tag = n => Number(n.toFixed(3)).toString();
const asText = p => p.map(tag).join("  ·  ");
function offline() {
    const url = URL.createObjectURL(new Blob([script],{type:"text/javascript"}));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    return worker;
}
const runner = studio?.runner ?? offline();

function remember() {
    undo.push(JSON.stringify({costs:mesh.costs, links:mesh.links, query}));
    if (undo.length > 24) undo.shift();
    $("undo").disabled = false;
}

function restore() {
    if (!undo.length) return;
    const prior = JSON.parse(undo.pop());
    query = prior.query;
    mesh.costs = prior.costs;
    mesh.links = prior.links;
    $("undo").disabled = !undo.length;
    solve();
}

function dispatch() {
    active = true;
    runner.postMessage({id:revision, mesh, query, language: navText("zh", "en"), wasm: sent ? null : wasm});
    sent = true;
}

function solve() {
    studio?.update(mesh, query);
    revision++;
    result = null;
    updatePanel();
    paint();
    if (!active) dispatch();
}

runner.onmessage = ({data}) => {
    active = false;
    if (data.id !== revision) return dispatch();
    result = data.result;
    updatePanel(data.error);
    paint();
};
runner.onerror = event => {
    active = false;
    updatePanel(event.message || navText("当前浏览器无法运行 WebAssembly，请用新版浏览器打开。", "Use a browser with WebAssembly support."));
};

function download(name, data) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data) + "\n"],{type:"application/json"}));
    link.download = title.slice(0,-5) + name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
