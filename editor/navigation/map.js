const teal="#70e3c4", amber="#ffc785", coral="#ff937f";
function stroke(a,b,color,size=1,dash=[]) {
    context.beginPath();
    context.moveTo(...a);
    context.lineTo(...b);
    context.strokeStyle=color;
    context.lineWidth=size;
    context.setLineDash(dash);
    context.stroke();
    context.setLineDash([]);
}
function dot(p,r,fill,edge,line=1) {
    context.beginPath();
    context.arc(...p,r,0,Math.PI*2);
    context.fillStyle=fill;
    context.fill();
    if (edge) {
        context.lineWidth=line;
        context.strokeStyle=edge;
        context.stroke();
    }
}
function label(p,text,style,color) {
    context.textBaseline="middle";
    context.textAlign="center";
    context.font=style;
    context.fillStyle=color;
    context.fillText(text,...p);
}
function flag(p,name,color) {
    dot(p,16,color+"24");
    dot(p,11,color,"#10232d",2);
    label([p[0],p[1]+.5],name,"bold 12px system-ui","#0f2027");
}
function grid() {
    const step=width<520?24:32;
    let y=dy%step;
    for (; y<height; y+=step) for (let x=dx%step; x<width; x+=step) {
        context.fillStyle="#90a4bd22";
        context.fillRect(x,y,1.4,1.4);
    }
}
/** A diagonal sliver can span the viewport without room for even one
 * digit. Require the whole label rectangle to be inside this convex face. */
function fits(p,polygon,text) {
    const w=4*text.length+4, h=9;
    let a=screen[polygon.at(-1)];
    for (const key of polygon) {
        const b=screen[key], x=b[0]-a[0], y=b[1]-a[1];
        if (Math.abs(x*(p[1]-a[1])-y*(p[0]-a[0]))<=w*Math.abs(y)+h*Math.abs(x)) return false;
        a=b;
    }
    return true;
}
function cell(id,onPath,obstructed) {
    const polygon=faces[id];
    const cost=weight(id), closed=cost===0, focus=id===hover;
    context.beginPath();
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for (const key of polygon) {
        const [x,y]=screen[key];
        context.lineTo(x,y);
        minX=Math.min(minX,x); maxX=Math.max(maxX,x);
        minY=Math.min(minY,y); maxY=Math.max(maxY,y);
    }
    if (maxX<0 || minX>width || maxY<0 || minY>height) return;
    context.closePath();
    context.fillStyle=obstructed ? "#664537" : closed ? "#653b41" : onPath ? "#215054" : cost>1 ? "#49413c" : "#293d54";
    context.fill();
    if (focus) { context.fillStyle="#ffffff21"; context.fill(); }
    context.strokeStyle=focus ? "#f2f9ff" : obstructed ? "#edaa71" : closed ? coral : onPath ? "#5ac8b3" : "#63819d";
    context.lineWidth=focus ? 2 : 1;
    context.stroke();
    if ((maxX-minX)>47 && (maxY-minY)>25) {
        const p=toScreen(nodes[id]), name=closed ? "×" : String(id);
        if (fits(p,polygon,name)) label(p,name,"600 12px ui-monospace,monospace",closed?coral:"#c0d2e6b8");
    }
}
function drawLink(link,id,used) {
    const a=toScreen(floorAt(link.from,...link.start)), b=toScreen(floorAt(link.to,...link.end));
    const off=query.disabled.includes(id);
    const color=off ? "#92a0b380" : used ? amber : "#f6bb7aaf";
    stroke(a,b,color,2,off?[2,5]:[5,5]);
    dot(a,3,"#111924",color,1.5);
    dot(b,3,"#111924",color,1.5);
    if (!link.both && !off && Math.hypot(a[0]-b[0],a[1]-b[1])>25) {
        const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
        const p=[(a[0]+b[0])/2,(a[1]+b[1])/2];
        for (const dir of [-.6,.6]) stroke(p,[p[0]-Math.cos(angle+dir)*9,p[1]-Math.sin(angle+dir)*9],color,2);
    }
}
function draw() {
    frame=0;
    if (!screen.length) return;
    context.clearRect(0,0,width,height);
    context.lineJoin=context.lineCap="round";
    grid();
    const visited=new Set(result?.cells), actions=new Set(result?.links);
    const covered=new Set(result?.obstructed);
    for (const id of ordered) cell(id,visited.has(id),covered.has(id));
    links().forEach((link,i)=>drawLink(link,i,actions.has(i)));
    const path=(result?.points || []).map(toScreen);
    for (let i=1; i<path.length; i++) {
        const ordinary=result.links[i]<0;
        stroke(path[i-1],path[i],"#0b1824b8",7);
        stroke(path[i-1],path[i],ordinary ? teal : amber,3.3,ordinary?[]:[7,6]);
    }
    for (let i=1; i<path.length-1; i++) dot(path[i],4,"#162932",teal,2);
    drawVolumes();
    const a=path[0] || toScreen(query.start), b=path.at(-1) || toScreen(query.end);
    if (Math.hypot(b[0]-a[0],b[1]-a[1])<20) {
        flag([a[0]-11,a[1]],"A",teal);
        flag([b[0]+11,b[1]],"B",amber);
    } else {
        flag(a,"A",teal);
        flag(b,"B",amber);
    }
    $("hint").textContent=hover<0 ? navText("拖曳平移  ·  滚轮缩放", "Drag to pan  ·  Scroll to zoom") :
        navText("面 ", "Face ") + hover + navText("   ·   高度 ", "   ·   Height ") + tag(nodes[hover][1]) + navText("   ·   代价 ", "   ·   Cost ") + weight(hover) +
        (covered.has(hover) ? navText("  ·  临时封闭","  ·  Obstructed") : "");
}
function paint() { if (!frame) frame=requestAnimationFrame(draw); }
