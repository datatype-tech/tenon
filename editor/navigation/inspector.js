const positions = ["start", "end"];
function setMode(next) {
    mode=next;
    for (const key of [...positions,"paint","obstacle"]) $(key).setAttribute("aria-pressed", key===mode);
    $("positions").hidden=!positions.includes(mode);
    $("obstacle-fields").hidden=mode!=="obstacle";
    updateObstacles();
    paint();
    $("weight-row").hidden=mode!=="paint";
}

function numeric(input,change) {
    input.required=true;
    input.onchange=()=>{
        if (!input.reportValidity()) return;
        remember();
        change(input.valueAsNumber);
        solve();
    };
}

function setupFields() {
    for (const mode of [...positions,"paint","obstacle"]) $(mode).onclick=()=>setMode(mode);
    for (const [i,id] of ["origin","goal"].entries()) {
        const type=positions[i];
        for (let k=0;k<3;k++) {
            const input=document.createElement("input");
            Object.assign(input,{id:type+k, type:"number", step:"any", min:-1000000, max:1000000});
            input.title=(i===0 ? navText("起点", "Start") : navText("终点", "End"))+" "+"XYZ"[k];
            input.setAttribute("aria-label",input.title);
            if (mesh.version===1 && k===1) input.disabled=true;
            numeric(input,value=>{query[type][k]=value;});
            $(id).append(input);
        }
    }
    for (const key of ["width","snap"]) numeric($(key),value=>{query[key]=value;});
    $("swap").onclick=()=>{
        remember();
        [query.start,query.end]=[query.end,query.start];
        solve();
    };
}

function row(tagName,text) {
    const el=document.createElement(tagName);
    el.textContent=text;
    return el;
}
function drawLinks() {
    const fragment=document.createDocumentFragment();
    const disabled=new Set(query.disabled);
    for (const [id,link] of links().entries()) {
        const wrap=row("div",""), label=row("label",""), toggle=document.createElement("input");
        wrap.className="row";
        toggle.type="checkbox";
        toggle.checked=!disabled.has(id);
        toggle.onchange=()=>{
            remember();
            query.disabled=toggle.checked ? query.disabled.filter(i=>i!==id) : [...query.disabled,id];
            solve();
        };
        const data=row("div",link.name);
        data.append(row("span",navText("面 ", "Face ")+link.from+(link.both?" ↔ ":" → ")+link.to+
            "  ·  "+tag(link.width)+navText(" m  ·  附加 ", " m  ·  Extra ")+tag(link.extra||0)));
        label.append(toggle,data);
        const remove=row("button","×");
        remove.title=navText("删除 ", "Delete ")+link.name;
        remove.setAttribute("aria-label",remove.title);
        remove.onclick=()=>{
            remember();
            mesh.links.splice(id,1);
            query.disabled=query.disabled.filter(i=>i!==id).map(i=>i>id?i-1:i);
            solve();
        };
        wrap.append(label,remove);
        fragment.append(wrap);
    }
    $("links").replaceChildren(fragment);
}
function showSteps() {
    const n=result?.points.length||0, rows=document.createDocumentFragment();
    $("total").textContent=n ? n+navText(" 个路点", " waypoints") : "";
    for (let i=0;i<Math.min(120,n);i++) {
        const li=row("li","");
        li.append(row("b",String(i+1).padStart(2,"0")),row("span",asText(result.points[i])));
        if (result.links[i]>=0) li.append(row("strong",links()[result.links[i]].name));
        rows.append(li);
    }
    if (n>120) rows.append(row("li",navText("显示前 120 个路点", "Showing the first 120 waypoints")));
    $("steps").replaceChildren(rows);
}
function updatePanel(error) {
    const state=error ? "error" : result?.status || "pending";
    $("status").dataset.state=state;
    $("status").textContent=({found:navText("可通行", "Reachable"),blocked:navText("不可达", "Blocked"),error:navText("检查失败", "Failed"),pending:navText("计算中", "Solving")})[state];
    $("notice").hidden=!error && state!=="blocked";
    $("notice").textContent=error || (result?.source<0 || result?.goal<0 ?
        navText("端点没有落在可通行面内。请重新拾取位置或调整吸附高度。", "Pick endpoints on walkable faces or adjust snap height.") : navText("检查封路、单向连接和通行宽度。", "Check blocked faces, one-way links and clearance."));
    $("length").textContent=state==="found" ? result.distance.toFixed(2) : "—";
    $("cost").textContent=state==="found" ? result.cost.toFixed(2) : "—";
    $("expanded").textContent=result?.expanded ?? "—";
    for (const key of positions) for (let axis=0;axis<3;axis++) {
        const field=$(key+axis);
        if (owner.activeElement!==field) field.value=tag(query[key][axis]);
    }
    for (const key of ["width","snap"]) $(key).value=query[key];
    $("connections").hidden=mesh.version===1;
    $("save-query").disabled=$("save-mesh").disabled=!result;
    $("add-link").disabled=!result || result.source<0 || result.goal<0 ||
        result.source===result.goal || links().length>=8192;
    if ($("add-link").disabled) $("new-link").hidden=true;
    if (!active && (result || error)) drawLinks();
    updateObstacles();
    showSteps();
}
