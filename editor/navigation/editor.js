if (!studio) document.title=title+" · Tenon 导航检查器";
owner.querySelector("h1").textContent=title;
$("info").textContent=faces.length.toLocaleString()+" 个面  ·  "+(mesh.version===2 ? "三维" : "平面")+"导航";
$("undo").onclick=restore;
$("save-mesh").onclick=()=>download("-edited.tnav",mesh);
$("save-query").onclick=()=>download("-query.json",query);
$("add-link").onclick=()=>{
    $("new-link").hidden=false;
    $("name").focus();
};
$("cancel").onclick=()=>$("new-link").hidden=true;
$("new-link").onsubmit=event=>{
    event.preventDefault();
    if ($("add-link").disabled) return;
    const name=$("name").value.trim();
    if (!name || new TextEncoder().encode(name).length>96) {
        $("name").setCustomValidity("请填写非空动作名，最多 96 个 UTF-8 字节。");
        $("name").reportValidity();
        return;
    }
    remember();
    const xz=p=>[p[0],p[2]];
    mesh.links??=[];
    mesh.links.push({name,from:result.source,to:result.goal,start:xz(query.start),end:xz(query.end),
        width:$("limit").valueAsNumber,extra:$("extra").valueAsNumber,both:$("both").checked});
    $("new-link").reset();
    $("new-link").hidden=true;
    solve();
};
$("name").oninput=()=>$("name").setCustomValidity("");
setupFields();
resize();
solve();
