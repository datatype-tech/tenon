/** Query-only obstacles never change the authored face costs or link data. */
const blockers=()=>query.obstacles||[];
const field=id=>$("obstacle-"+id);
const bodyHeight=body=>body.shape==="box" ? body.size[1] : body.height;
const bodyTitle=body=>body.shape==="box" ? navText("箱体","Box") : navText("圆柱","Cylinder");
let chosenBlocker=blockers().length ? 0 : -1;
let listedBlockers="";

function selectObstacle(id) {
    chosenBlocker=id;
    setMode("obstacle");
}

function shapeFields() {
    const box=field("kind").value==="box";
    for (const key of ["box","cylinder","center"]) {
        const group=field(key);
        group.hidden=key==="center" ? chosenBlocker<0 : (key==="box")!==box;
        for (const input of group.querySelectorAll("input")) input.disabled=group.hidden;
    }
}

function updateObstacles() {
    const bodies=blockers();
    if (!bodies[chosenBlocker]) chosenBlocker=-1;
    const count=bodies.length;
    const caption=navText(count+" 个障碍",count+(count===1?" obstacle":" obstacles"));
    const summary=field("summary");
    summary.hidden=!count;
    summary.textContent=caption+"  ·  "+(result?.obstructed ?
        result.obstructed.length+navText(" 个面临时封闭",result.obstructed.length===1 ? " face covered" : " faces covered") : "—");
    summary.title=result?.tested===undefined ? "" : navText("检查面数 ","Face tests ")+result.tested;
    if (mode!=="obstacle") return;
    const names=bodies.map((item,i)=>String(i+1).padStart(2,"0")+"  ·  "+bodyTitle(item));
    const key=names.join("|")+"#";
    const select=field("id");
    if (listedBlockers!==key) {
        listedBlockers=key;
        select.replaceChildren();
        const option=(title,id)=>select.append(new Option(title,String(id)));
        if (count<64) option(navText("新建障碍","New obstacle"),-1);
        names.forEach(option);
    }
    if (count===64 && chosenBlocker===-1) chosenBlocker=63;
    select.value=String(chosenBlocker);
    field("add").disabled=count>=64 || chosenBlocker<0;
    field("delete").disabled=chosenBlocker<0;
    const item=bodies[chosenBlocker];
    if (item) {
        field("kind").value=item.shape;
        const data={height:bodyHeight(item),padding:item.padding??0,standing:item.standing??1.8,
            x:item.size?.[0],z:item.size?.[2],yaw:item.yaw??0,radius:item.radius,
            cx:item.center[0],cy:item.center[1],cz:item.center[2]};
        for (const [id,value] of Object.entries(data)) {
            const input=field(id);
            if (value!==undefined && owner.activeElement!==input) input.value=String(+value.toPrecision(8));
        }
    }
    shapeFields();
    field("help").textContent=item ?
        navText("点击导航面或拖动编号移动。仅保存在查询中。","Click a face or drag the number to move. Saved in the query only.") :
        navText("点击导航面放置。临时障碍不会改写网格。","Click a face to place. Temporary obstacles leave the mesh unchanged.");
}

/** Snap the base of a newly placed or moved volume to the picked point. */
function placeObstacle(point,changed) {
    const bodies=blockers(), old=bodies[chosenBlocker];
    if (!old && (!point || bodies.length>=64)) return;
    const val=key=>field(key).valueAsNumber;
    const form=field("fields");
    const h=val("height");
    const box=field("kind").value==="box";
    field("padding").max=box ? 1000000 : Math.max(0,1000000-val("radius"));
    if (!form.reportValidity()) return;
    const center=point ? [point[0],point[1]+h/2,point[2]] : [...old.center];
    if (!point && changed==="height") center[1]+=(h-bodyHeight(old))/2;
    const axis=["cx","cy","cz"].indexOf(changed);
    if (axis>=0) center[axis]=val(changed);
    if (center.some(n=>!Number.isFinite(n) || Math.abs(n)>1e6)) {
        field("help").textContent=navText("中心超出坐标范围。","Center exceeds the coordinate range.");
        return;
    }
    const props={center,padding:old?.padding??0,standing:old?.standing??1.8};
    const read=(key,prior)=>!old || changed===key || prior===undefined ? val(key) : prior;
    props.padding=read("padding",props.padding);
    props.standing=read("standing",props.standing);
    const height=read("height",old && bodyHeight(old));
    const body=box ? {...props,shape:"box",yaw:read("yaw",old?.yaw),
        size:[read("x",old?.size?.[0]),height,read("z",old?.size?.[2])]} :
        {...props,shape:"cylinder",height,radius:read("radius",old?.radius)};
    remember();
    if (!old) chosenBlocker=bodies.length;
    bodies[chosenBlocker]=body;
    query.obstacles=bodies;
    solve();
}

function setupObstacles() {
    const form=field("fields");
    form.onsubmit=event=>event.preventDefault();
    for (const axis of "xyz") {
        const label=row("label",navText("中心 ","Center ")+axis.toUpperCase());
        const input=document.createElement("input");
        Object.assign(input,{id:"obstacle-c"+axis,type:"number",min:-1e6,step:"any"});
        label.append(input);
        field("center").append(label);
    }
    for (const input of form.querySelectorAll("input")) {
        input.required=true;
        if (!input.max) input.max=1e6;
        input.onchange=()=>placeObstacle(null,input.id.slice(9));
    }
    field("kind").onchange=()=>{ shapeFields(); placeObstacle(null,"kind"); };
    field("id").onchange=()=>selectObstacle(+field("id").value);
    field("add").onclick=()=>selectObstacle(-1);
    field("summary").onclick=()=>selectObstacle(chosenBlocker<0 ? 0 : chosenBlocker);
    field("delete").onclick=()=>{
        if (chosenBlocker<0) return;
        remember();
        query.obstacles.splice(chosenBlocker,1);
        chosenBlocker=Math.min(chosenBlocker,query.obstacles.length-1);
        if (!query.obstacles.length) delete query.obstacles;
        solve();
    };
}
