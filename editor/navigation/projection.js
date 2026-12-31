/** Orthographic inspection diagram. XZ and isometric views share the exact
 * coordinates supplied to the runtime and the same triangle hit test. */
const canvas = $("map"), context = canvas.getContext("2d");
let width=0, height=0, zoom=1, dx=0, dy=0, topView=false, turn=0, hover=-1;
let base=1, cosine=1, sine=0, tilt=.49, pitch=.87, x0=0, y0=0;
let projected=[], ordered=[], screen=[], frame=0;

function project(p) {
    return [cosine*p[0] - sine*p[2], (sine*p[0]+cosine*p[2])*tilt-pitch*p[1],
        (sine*p[0]+cosine*p[2])*pitch+tilt*p[1]];
}

function place(p) {
    return [(p[0]-x0)*zoom*base + width/2+dx, (p[1]-y0)*zoom*base + height/2+dy];
}
const toScreen = p => place(project(p));

function setProjection() {
    const a=topView ? 0 : .54 + turn*Math.PI/2;
    cosine=Math.cos(a); sine=Math.sin(a);
    tilt=topView ? 1 : .57;
    pitch=Math.sqrt(1-tilt*tilt);
    projected=vertices.map(project);
    const depths=nodes.map(p=>project(p)[2]);
    ordered=Array.from(faces.keys()).sort((i,j)=>depths[i]-depths[j] || i-j);
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    for (const ids of faces) for (const id of ids) {
        const [x,y]=projected[id];
        l=Math.min(l,x); r=Math.max(r,x); t=Math.min(t,y); b=Math.max(b,y);
    }
    base=Math.min(width*.82/Math.max(.00001,r-l),Math.max(height-156,height*.54)/Math.max(.00001,b-t));
    x0=(r+l)/2; y0=(t+b)/2;
    refreshProjection();
}

function refreshProjection() {
    hover=-1;
    screen=projected.map(place);
    paint();
}

function fit() {
    dx=0; dy=0; zoom=1;
    setProjection();
}

function resize() {
    width=canvas.clientWidth;
    height=canvas.clientHeight;
    const scale=Math.min(devicePixelRatio||1, 3, 4096/Math.max(width,height));
    canvas.width=Math.max(1,Math.round(width*scale));
    canvas.height=Math.max(1,Math.round(height*scale));
    context.setTransform(scale,0,0,scale,0,0);
    fit();
}
const observer=new ResizeObserver(resize);
observer.observe(canvas);

function scaleAt(factor,x,y) {
    const k=Math.max(.4,Math.min(256,zoom*factor))/zoom;
    dx=(1-k)*(x-width/2)+k*dx;
    dy=(1-k)*(y-height/2)+k*dy;
    zoom*=k;
    refreshProjection();
}

function pick(x,y) {
    for (let j=ordered.length-1; j>=0; j--) {
        const id=ordered[j], polygon=faces[id], a=screen[polygon[0]];
        for (let i=2; i<polygon.length; i++) {
            const b=screen[polygon[i-1]], c=screen[polygon[i]];
            const bx=b[0]-a[0], by=b[1]-a[1], cx=c[0]-a[0], cy=c[1]-a[1], det=bx*cy-by*cx;
            if (Math.abs(det)<1e-10) continue;
            const u=((x-a[0])*cy-(y-a[1])*cx)/det;
            if (u<0 || u>1) continue;
            const v=((y-a[1])*bx-(x-a[0])*by)/det;
            if (v<0 || u+v>1) continue;
            const p=vertices[polygon[0]], q=vertices[polygon[i-1]], r=vertices[polygon[i]];
            return {id,point:p.map((n,k)=>n+(q[k]-n)*u+(r[k]-n)*v)};
        }
    }
    return {id:-1};
}

function selectCell({id,point}) {
    if (id<0) return;
    if (mode==="obstacle") return placeObstacle(point);
    if (mode==="paint") {
        const value=$("weight").valueAsNumber;
        if (!Number.isInteger(value) || value<0 || value>255) return $("weight").reportValidity();
        if (weight(id)===value) return;
        remember();
        mesh.costs ??= faces.map(()=>1);
        mesh.costs[id]=value;
    } else {
        remember();
        query[mode]=point;
        setMode(mode==="start" ? "end" : "start");
    }
    solve();
}

const contacts=new Map();
let drag=null;
function gesture() {
    const [a,b]=contacts.values();
    if (!a) return null;
    if (!b) return {...a,size:0};
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,size:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
}
canvas.onpointerdown=e=>{
    if (contacts.size>=2 || e.button!==0) return;
    canvas.setPointerCapture(e.pointerId);
    contacts.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
    if (contacts.size===1) grab(e.offsetX,e.offsetY);
    else if (moving) drop(false);
    drag={...gesture(),dx,dy,moved:contacts.size===2};
};
canvas.onpointermove=e=>{
    if (!drag) {
        const id=pick(e.offsetX,e.offsetY).id;
        if (id!==hover) { hover=id; paint(); }
    } else if (contacts.has(e.pointerId)) {
        contacts.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
        const point=gesture(), x=point.x-drag.x, y=point.y-drag.y;
        if (point.size) {
            dx+=x; dy+=y;
            scaleAt(point.size/drag.size,point.x,point.y);
            drag={...point,dx,dy,moved:true};
        } else {
            if (Math.hypot(x,y)>5) drag.moved=true;
            if (moving && drag.moved) return previewMove(point.x,point.y);
            if (drag.moved) { dx=drag.dx+x; dy=drag.dy+y; refreshProjection(); }
        }
    }
};
function release(e) {
    if (!contacts.delete(e.pointerId)) return;
    if (moving) drop(e.type==="pointerup" && drag.moved);
    else if (e.type==="pointerup" && !drag.moved) selectCell(pick(e.offsetX,e.offsetY));
    drag=contacts.size?{...gesture(),dx,dy,moved:true}:null;
}
canvas.onpointerup=canvas.onlostpointercapture=canvas.onpointercancel=release;
canvas.onpointerleave=()=>{hover=-1; paint();};
canvas.onwheel=e=>{
    e.preventDefault();
    scaleAt(Math.exp(-Math.sign(e.deltaY)*.18),e.offsetX,e.offsetY);
};
$("in").onclick=()=>scaleAt(1.25,width/2,height/2);
$("out").onclick=()=>scaleAt(.8,width/2,height/2);
$("rotate").onclick=()=>{ turn=(turn+1)%4; fit(); };
$("fit").onclick=fit;
$("view").onclick=()=>{
    topView=!topView;
    $("view").textContent=topView ? navText("立体", "3D") : navText("俯视", "Top");
    $("rotate").disabled=topView;
    fit();
};
