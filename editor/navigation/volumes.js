/** Project the physical obstacle and its rounded agent clearance into the same camera as the cells. */
function footprint(body,margin) {
    const points=[], yaw=(body.yaw||0)*Math.PI/180, cs=Math.cos(yaw), sn=Math.sin(yaw);
    const [x,,z]=body.center;
    const radius=body.shape==="box" ? margin : body.radius+margin;
    for (let corner=0;corner<4;corner++) {
        const hx=body.size ? body.size[0]*(corner===0 || corner===3 ? .5 : -.5) : 0;
        const hz=body.size ? body.size[2]*(corner<2 ? .5 : -.5) : 0;
        const steps=radius ? 8 : 0;
        for (let k=0;k<=steps;k++) {
            const angle=Math.PI/2*(corner+k/8);
            const a=hx+radius*Math.cos(angle), b=hz+radius*Math.sin(angle);
            points.push([x+a*cs+b*sn,z+b*cs-a*sn]);
        }
    }
    return points;
}

function obstacleBase(body) {
    const [x,y,z]=body.center;
    return [x,y-bodyHeight(body)/2,z];
}

function outline(ring,fill,edge,pattern=[]) {
    context.beginPath();
    for (const point of ring) context.lineTo(...point);
    context.closePath();
    context.fillStyle=fill;
    context.fill();
    context.strokeStyle=edge;
    context.setLineDash(pattern);
    context.lineWidth=1.25;
    context.stroke();
    context.setLineDash([]);
}

let moving=null;
function drawVolumes() {
    const items=blockers().map((body,id)=>({body,id,depth:project(body.center)[2]}));
    items.sort((a,b)=>a.depth-b.depth);
    for (const {body,id} of items) {
        const show=moving?.id===id && moving.next ? {...body,center:moving.next} : body;
        const y=obstacleBase(show)[1], h=bodyHeight(show);
        const mapAt=level=>([x,z])=>toScreen([x,level,z]);
        const shape=footprint(show,0);
        const base=shape.map(mapAt(y)), top=shape.map(mapAt(y+h));
        const focus=mode==="obstacle" && id===chosenBlocker;
        const color=focus ? "#ffd599" : "#ffad81";
        if (show.padding) outline(footprint(show,show.padding).map(mapAt(y)),"#ffba7024",color,[4,4]);
        outline(base,"#bd553144",color+"bb");
        if (!topView) {
            const sides=top.length;
            for (let i=0;i<sides;i++) {
                const j=(i+1)%sides;
                if (top[i][0]<=top[j][0]) continue;
                outline([base[i],base[j],top[j],top[i]],"#ab513ba8",sides===4 ? color+"ba" : "#e6986725");
            }
        }
        outline(top,focus ? "#b96a3efa" : "#964e40e6",color);
        const p=toScreen(show.center);
        dot(p,11,"#291f1a",color,focus ? 2 : 1);
        label(p,String(id+1),"bold 11px system-ui",color);
    }
}

/** Dragging a handle updates only the overlay. Rebuild the route once on release. */
function grab(x,y) {
    if (mode!=="obstacle") return false;
    let best=null;
    for (const [id,body] of blockers().entries()) {
        const [u,v]=toScreen(body.center), depth=project(body.center)[2];
        if (Math.hypot(u-x,v-y)>14 || (best && best.depth>depth)) continue;
        const [a,b]=toScreen(obstacleBase(body));
        best={id,depth,x:a-x,y:b-y,body};
    }
    if (!best) return false;
    moving=best;
    selectObstacle(best.id);
    return true;
}

function previewMove(x,y) {
    const hit=pick(x+moving.x,y+moving.y);
    moving.point=hit.point;
    moving.next=hit.point && [hit.point[0],hit.point[1]+bodyHeight(moving.body)/2,hit.point[2]];
    hover=hit.id;
    paint();
}

function drop(commit) {
    const mark=moving;
    moving=null;
    if (commit && mark?.point && mark.body===blockers()[chosenBlocker]) placeObstacle(mark.point);
    paint();
}
